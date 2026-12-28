// The managed flagship Postgres alone, at resource-group scope: reads the VNet's delegated `postgres` subnet and the
// private DNS zone that modules/foundation.bicep made, and creates only the server (server.bicep) and, given
// addresses, its alerts (alerts.bicep). In another region than the core (remoteVnetCidr set) it adds that region's
// VNet, peered with the core's (region-net.bicep). apply.sh runs it.
targetScope = 'resourceGroup'

param prefix string = 'jeffi-prod'
@description('The server\'s region. The core VNet\'s own region unless remoteVnetCidr is set (apply.sh: PG_LOCATION).')
param location string = resourceGroup().location
@description('Unique across Azure: it is the host name. A second server (the move between regions) needs another one.')
param serverName string = '${prefix}-pg'
@description('Empty: the core VNet\'s postgres subnet. Set: a VNet with this range in `location`, peered with the core\'s; its postgres subnet is the range\'s third /24, as in the core VNet.')
param remoteVnetCidr string = ''
@description('Any Standard_B (Burstable), Standard_D (General Purpose) or Standard_E (Memory Optimized) size the region offers; the tier follows from tiers.json. Default General Purpose 2 vCores / 8 GiB: Central India offers no Burstable size (B2s refused 25 Dec).')
param size string = 'Standard_D2ds_v5'
@description('Premium SSD GiB; grows by itself (doubling) when free space runs low, never shrinks.')
param storageGb int = 64
param backupDays int = 14
param geoBackup bool = true
@description('Left empty: no zone (Microsoft declined zonal access in Central India); apply.sh passes none.')
param zone string = ''
@description('Left Disabled: no high availability; apply.sh passes none.')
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
@description('Who gets the server\'s alerts (alerts.bicep); none: no alert rules. apply.sh takes them from PG_ALERT_EMAILS.')
param alertEmails array = []

@description('The max_connections Azure gives the size, for the connections alert; apply.sh works it out (concepts-limits).')
param maxConnections int = 859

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

var remote = !empty(remoteVnetCidr)

module regionNet 'region-net.bicep' = if (remote) {
  name: 'jeffi-postgres-region-net'
  params: {
    prefix: prefix
    location: location
    vnetCidr: remoteVnetCidr
    // Guarded: a module's parameters can be evaluated even when its condition is false.
    pgSubnetCidr: remote ? cidrSubnet(remoteVnetCidr, 24, 2) : ''
    coreVnetName: vnet.name
    dnsZoneName: dnsZone.name
    tags: tags
  }
}

module pg 'server.bicep' = {
  name: 'jeffi-postgres-server-${serverName}'
  params: {
    name: serverName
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
    subnetId: remote ? regionNet!.outputs.subnetId : subnet.id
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

module alerts 'alerts.bicep' = if (!empty(alertEmails)) {
  name: 'jeffi-postgres-alerts-${serverName}'
  params: {
    prefix: prefix
    serverName: serverName
    serverId: pg.outputs.id
    burstable: startsWith(size, 'Standard_B')
    maxConnections: maxConnections
    emails: alertEmails
    tags: tags
  }
}

output name string = pg.outputs.name
output fqdn string = pg.outputs.fqdn
output tier string = pg.outputs.tier
output location string = location
