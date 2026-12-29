// A managed server in another region than the core (main.bicep, when apply.sh gets PG_LOCATION): a VNet there with
// only a delegated `postgres` subnet, global peering both ways with the core VNet and a link of the same private DNS
// zone, so the core resolves and reaches the server as one of its own. Store nodes on AWS go through the core's
// Tailscale route, which must name this subnet too (README, Another region now). No NSG: the core's postgres subnet
// has none either; the server has no public address.
param prefix string
param location string
param vnetCidr string
param pgSubnetCidr string
param coreVnetName string
param dnsZoneName string
param tags object = {}

resource coreVnet 'Microsoft.Network/virtualNetworks@2024-05-01' existing = {
  name: coreVnetName
}

resource dnsZone 'Microsoft.Network/privateDnsZones@2024-06-01' existing = {
  name: dnsZoneName
}

resource vnet 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: '${prefix}-${location}-vnet'
  location: location
  tags: tags
  properties: {
    addressSpace: {
      addressPrefixes: [
        vnetCidr
      ]
    }
    subnets: [
      {
        name: 'postgres'
        properties: {
          addressPrefix: pgSubnetCidr
          delegations: [
            {
              name: 'flexibleServers'
              properties: {
                serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers'
              }
            }
          ]
        }
      }
    ]
  }
}

// The core masquerades what it routes from the tailnet, so no forwarded traffic crosses the peering.
resource toCore 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings@2024-05-01' = {
  parent: vnet
  name: 'to-${coreVnetName}'
  properties: {
    remoteVirtualNetwork: {
      id: coreVnet.id
    }
    allowVirtualNetworkAccess: true
    allowForwardedTraffic: false
    allowGatewayTransit: false
    useRemoteGateways: false
  }
}

resource fromCore 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings@2024-05-01' = {
  parent: coreVnet
  name: 'to-${vnet.name}'
  properties: {
    remoteVirtualNetwork: {
      id: vnet.id
    }
    allowVirtualNetworkAccess: true
    allowForwardedTraffic: false
    allowGatewayTransit: false
    useRemoteGateways: false
  }
}

resource dnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  parent: dnsZone
  name: vnet.name
  location: 'global'
  tags: tags
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: vnet.id
    }
  }
}

output subnetId string = '${vnet.id}/subnets/postgres'
output vnetName string = vnet.name
