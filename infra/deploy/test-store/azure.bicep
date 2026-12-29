// The test store's Azure side (infra/deploy/test-store/README.md), in a resource group of its own: a Key Vault for its
// secrets and the one identity the Razer box takes, by the same short-lived tokens as its AWS role. It reads and
// writes that vault and nothing else: production's vault is in another group and grants it nothing.
// Deployed by infra/deploy/test-store/cloud.sh; deleting the group removes it all.
param location string = resourceGroup().location
param name string = 'jeffi-test-store'
@minLength(3)
@maxLength(24)
param vaultName string = 'jeffi-test-kv'
@description('The box\'s token issuer: https://<the CDN of the AWS stack>.')
param issuerUrl string

var tags = { project: 'jeffi-stores', env: 'test' }
var secretsOfficer = 'b86a8fe4-44ce-4948-aee5-eccb2c155cd7'

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: vaultName
  location: location
  tags: tags
  properties: {
    tenantId: tenant().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 7
  }
}

resource box 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: name
  location: location
  tags: tags
}

resource trust 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  parent: box
  name: 'razer-box'
  properties: {
    issuer: issuerUrl
    subject: name
    audiences: ['api://AzureADTokenExchange']
  }
}

// Officer, not User: the store's own code creates its database password there (tenant-db-secret.ts).
resource vaultRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, box.id, secretsOfficer)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', secretsOfficer)
    principalId: box.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

output clientId string = box.properties.clientId
output tenantId string = tenant().tenantId
output vaultName string = vault.name
