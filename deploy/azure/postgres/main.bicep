// The managed flagship Postgres alone, at resource-group scope: reads the VNet's delegated `postgres` subnet and the
// private DNS zone that modules/foundation.bicep made, and creates only the server (server.bicep). apply.sh runs it.
targetScope = 'resourceGroup'

param prefix string = 'jeffi-prod'
param location string = resourceGroup().location
@description('General Purpose 2 vCores / 8 GiB. Central India offers no Burstable size.')
param size string = 'Standard_D2ds_v5'
@description('Premium SSD GiB; grows by itself (doubling) when free space runs low, never shrinks.')
param storageGb int = 64
param backupDays int = 14
param geoBackup bool = true
param zone string = ''
param highAvailability string = 'Disabled'
@description('Fixed once the server exists; the same name as the pod\'s superuser, so the scripts need no second name.')
param adminLogin string = 'jeffiadmin'
@secure()
param adminPassword string
@description('Sunday 20:30 UTC = Monday 02:00 IST.')
param maintenance object = {
  dayOfWeek: 0
  startHour: 20
  startMinute: 30
}
param tags object = {
  project: 'jeffi-stores'
  env: 'prod'
}

resource vnet 'Microsoft.Network/virtualNetworks@2024-05-01' existing = {
  name: '${prefix}-vnet'
}

resource subnet 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' existing = {
  parent: vnet
  name: 'postgres'
}

resource dnsZone 'Microsoft.Network/privateDnsZones@2024-06-01' existing = {
  name: '${prefix}.private.postgres.database.azure.com'
}

module pg 'server.bicep' = {
  name: 'jeffi-postgres-server'
  params: {
    name: '${prefix}-pg'
    location: location
    tags: tags
    size: size
    storageGb: storageGb
    backupDays: backupDays
    geoBackup: geoBackup
    zone: zone
    highAvailability: highAvailability
    adminLogin: adminLogin
    adminPassword: adminPassword
    subnetId: subnet.id
    dnsZoneId: dnsZone.id
    maintenance: maintenance
    extensions: [
      'pg_trgm'
      'uuid-ossp'
      'unaccent'
      'vector'
    ]
  }
}

output name string = pg.outputs.name
output fqdn string = pg.outputs.fqdn
output tier string = pg.outputs.tier
