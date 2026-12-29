// The managed flagship Postgres (Azure Database for PostgreSQL flexible server): the server in the VNet's delegated
// subnet and private DNS zone, its day-one settings and a delete lock. Only main.bicep beside it uses this module;
// the database itself is created by the move scripts (infra/deploy/azure/pg-managed), with the pod's owner and collation.
param name string
param location string
param tags object = {}
@description('Compute size; the tier follows from its family (tiers.json).')
param size string
param storageGb int
@minValue(7)
@maxValue(35)
param backupDays int
@description('Backups copied to the paired region (South India); can only be chosen when the server is created.')
param geoBackup bool
@description('Availability zone 1, 2 or 3; empty lets Azure choose.')
param zone string
@allowed([
  'Disabled'
  'SameZone'
  'ZoneRedundant'
])
param highAvailability string
param adminLogin string
@secure()
param adminPassword string
param subnetId string
param dnsZoneId string
@description('Weekly maintenance window start in UTC: dayOfWeek (0 = Sunday), startHour, startMinute.')
param maintenance object
param extensions array

var tier = loadJsonContent('tiers.json')[substring(size, 0, 10)]

// One configuration write at a time (the server refuses overlapping ones). max_connections stays the size's default
// (859 at 8 GiB, 1718 at 16 GiB); log_connections and log_disconnections are on by default, as on the pod.
var settings = [
  {
    name: 'azure.extensions' // CREATE EXTENSION works only for these: admin-service/database/extensions.sql
    value: join(extensions, ',')
  }
  {
    name: 'require_secure_transport' // TLS only (the default, pinned)
    value: 'on'
  }
  {
    name: 'log_min_duration_statement' // slow-query log: statements over 1 s, as the pod
    value: '1000'
  }
  {
    name: 'log_statement' // schema and role changes, as the pod; passwords only ever arrive as SCRAM verifiers
    value: 'ddl'
  }
  {
    name: 'work_mem' // kB, as the pod
    value: '8192'
  }
  {
    name: 'maintenance_work_mem' // kB, as the pod: index builds in a restore
    value: '262144'
  }
  {
    name: 'logfiles.download_enable' // those logs downloadable, without paying for Log Analytics
    value: 'on'
  }
  {
    name: 'logfiles.retention_days' // the most the service keeps
    value: '7'
  }
]

resource server 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: name
  location: location
  tags: tags
  sku: {
    name: size
    tier: tier
  }
  properties: {
    version: '16'
    availabilityZone: empty(zone) ? null : zone
    administratorLogin: adminLogin
    administratorLoginPassword: adminPassword
    storage: {
      storageSizeGB: storageGb
      autoGrow: 'Enabled'
      type: 'Premium_LRS'
    }
    backup: {
      backupRetentionDays: backupDays
      geoRedundantBackup: geoBackup ? 'Enabled' : 'Disabled'
    }
    highAvailability: {
      mode: highAvailability
    }
    maintenanceWindow: {
      customWindow: 'Enabled'
      dayOfWeek: maintenance.dayOfWeek
      startHour: maintenance.startHour
      startMinute: maintenance.startMinute
    }
    authConfig: {
      activeDirectoryAuth: 'Disabled'
      passwordAuth: 'Enabled'
    }
    network: {
      delegatedSubnetResourceId: subnetId
      privateDnsZoneArmResourceId: dnsZoneId
      publicNetworkAccess: 'Disabled'
    }
  }
}

@batchSize(1)
resource config 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = [for s in settings: {
  parent: server
  name: s.name
  properties: {
    value: s.value
    source: 'user-override'
  }
}]

// Deleting the server deletes its backups with it. Settings and scaling stay possible; SQL is not affected.
resource noDelete 'Microsoft.Authorization/locks@2020-05-01' = {
  name: '${name}-no-delete'
  scope: server
  properties: {
    level: 'CanNotDelete'
    notes: 'The flagship database. Deleting the server also deletes its backups: remove this lock only on purpose.'
  }
  dependsOn: [
    config
  ]
}

output id string = server.id
output name string = server.name
output fqdn string = server.properties.fullyQualifiedDomainName
output tier string = tier
