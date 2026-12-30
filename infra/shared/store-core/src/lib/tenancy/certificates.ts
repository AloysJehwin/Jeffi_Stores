import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { execFileSync } from 'child_process'
import os from 'os'
import { repoPath } from '@/lib/shared/paths'

const CERTS_DIR = repoPath('certs')

interface CertificateResult {
  p12Buffer: Buffer
  p12Password: string
  serialNumber: string
  expiresAt: Date
  downloadToken: string
}

export async function generateClientCertificate(adminUsername: string, _adminId: string, ou = 'Admin'): Promise<CertificateResult> {
  if (!/^[a-zA-Z0-9._@-]{1,64}$/.test(adminUsername)) {
    throw new Error('Invalid username format for certificate generation')
  }
  if (!/^[A-Za-z0-9 ]{1,32}$/.test(ou)) {
    throw new Error('Invalid organizational unit for certificate generation')
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cert-'))
  const keyPath = path.join(tmpDir, 'client-key.pem')
  const csrPath = path.join(tmpDir, 'client.csr')
  const certPath = path.join(tmpDir, 'client-cert.pem')
  const extPath = path.join(tmpDir, 'ext.cnf')
  const p12Path = path.join(tmpDir, 'client.p12')
  const caKeyPath = path.join(CERTS_DIR, 'ca-key.pem')
  const caCertPath = path.join(CERTS_DIR, 'ca-cert.pem')

  const serialHex = crypto.randomBytes(16).toString('hex')
  const p12Password = crypto.randomBytes(8).toString('hex')
  const downloadToken = crypto.randomUUID()

  try {
    execFileSync('openssl', ['genrsa', '-out', keyPath, '4096'], { stdio: 'pipe' })

    const subject = `/C=IN/ST=Chhattisgarh/L=Raipur/O=Jeffi Stores/OU=${ou}/CN=${adminUsername}`
    execFileSync('openssl', ['req', '-new', '-key', keyPath, '-out', csrPath, '-subj', subject], { stdio: 'pipe' })

    fs.writeFileSync(
      extPath,
      [
        'basicConstraints = CA:FALSE',
        'keyUsage = digitalSignature, keyEncipherment',
        'extendedKeyUsage = clientAuth',
        'subjectKeyIdentifier = hash',
        'authorityKeyIdentifier = keyid,issuer',
      ].join('\n')
    )

    execFileSync(
      'openssl',
      [
        'x509',
        '-req',
        '-days',
        '365',
        '-in',
        csrPath,
        '-CA',
        caCertPath,
        '-CAkey',
        caKeyPath,
        '-out',
        certPath,
        '-extfile',
        extPath,
        '-set_serial',
        `0x${serialHex}`,
      ],
      { stdio: 'pipe' }
    )

    execFileSync(
      'openssl',
      [
        'pkcs12',
        '-export',
        '-out',
        p12Path,
        '-inkey',
        keyPath,
        '-in',
        certPath,
        '-certfile',
        caCertPath,
        '-name',
        `${adminUsername}-admin-cert`,
        '-passout',
        `pass:${p12Password}`,
      ],
      { stdio: 'pipe' }
    )

    const p12Buffer = fs.readFileSync(p12Path)

    const now = new Date()
    const expiresAt = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000)

    return {
      p12Buffer,
      p12Password,
      serialNumber: serialHex,
      expiresAt,
      downloadToken,
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}
