// Metric alerts on the managed flagship Postgres, mailed through one action group. Metric names and units:
// learn.microsoft.com/azure/postgresql/monitor/concepts-monitoring. main.bicep adds this module only when apply.sh
// gets addresses (PG_ALERT_EMAILS); a run without them leaves alerts already made as they are. Every rule is checked
// every 5 minutes and mails again when it clears.
param prefix string
@description('Names the action group and rules, so a second server (the move between regions) gets its own.')
param serverName string = '${prefix}-pg'
param serverId string
param burstable bool
@description('max_connections of the size (concepts-limits); the service reserves 15 of them.')
param maxConnections int
param emails array
param tags object = {}

var rules = concat([
  {
    name: 'down'
    metric: 'is_db_alive'
    operator: 'LessThan'
    threshold: 1
    aggregation: 'Maximum'
    window: 'PT5M'
    severity: 0
    text: 'The server has been down for 5 minutes.'
  }
  {
    name: 'storage'
    metric: 'storage_percent'
    operator: 'GreaterThan'
    threshold: 80
    aggregation: 'Average'
    window: 'PT15M'
    severity: 2
    text: 'Storage over 80%: autogrow doubles the disk and its price here; at 95% the server turns read-only.'
  }
  {
    name: 'cpu'
    metric: 'cpu_percent'
    operator: 'GreaterThan'
    threshold: 85
    aggregation: 'Average'
    window: 'PT30M'
    severity: 2
    text: 'CPU over 85% for 30 minutes: look at the slow-query log before a bigger size.'
  }
  {
    name: 'memory'
    metric: 'memory_percent'
    operator: 'GreaterThan'
    threshold: 90
    aggregation: 'Average'
    window: 'PT30M'
    severity: 2
    text: 'Memory over 90% for 30 minutes: too many connections, or a heavy query.'
  }
  {
    name: 'connections'
    metric: 'active_connections'
    operator: 'GreaterThan'
    threshold: (maxConnections - 15) * 8 / 10
    aggregation: 'Maximum'
    window: 'PT15M'
    severity: 2
    text: 'Over 80% of the usable connections: a pod holding too many, or time for PgBouncer or a bigger size.'
  }
  {
    name: 'failed-logins'
    metric: 'connections_failed'
    operator: 'GreaterThan'
    threshold: 10
    aggregation: 'Total'
    window: 'PT15M'
    severity: 2
    text: 'Over 10 failed connections in 15 minutes: a wrong password, a client without TLS or the connection limit. The server logs name them.'
  }
  {
    name: 'iops'
    metric: 'disk_iops_consumed_percentage'
    operator: 'GreaterThan'
    threshold: 90
    aggregation: 'Average'
    window: 'PT30M'
    severity: 3
    text: 'The disk has used its IOPS for 30 minutes (64 GiB: 240, bursting to 3,500): grow the storage.'
  }
  {
    name: 'xid'
    metric: 'maximum_used_transactionIDs'
    operator: 'GreaterThan'
    threshold: 1000000000
    aggregation: 'Maximum'
    window: 'PT1H'
    severity: 2
    text: 'Over a billion transaction IDs in use: autovacuum is falling behind; near two billion PostgreSQL stops writes.'
  }
], burstable ? [
  {
    name: 'cpu-credits'
    metric: 'cpu_credits_remaining'
    operator: 'LessThan'
    threshold: 30
    aggregation: 'Average'
    window: 'PT15M'
    severity: 2
    text: 'Burstable CPU credits nearly spent: the server is about to be held to its base speed.'
  }
] : [])

resource mail 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: '${serverName}-alerts'
  location: 'Global'
  tags: tags
  properties: {
    groupShortName: 'jeffi-pg'
    enabled: true
    emailReceivers: [for (address, i) in emails: {
      name: 'mail-${i + 1}'
      emailAddress: address
      useCommonAlertSchema: true
    }]
  }
}

resource alert 'Microsoft.Insights/metricAlerts@2018-03-01' = [for r in rules: {
  name: '${serverName}-${r.name}'
  location: 'global'
  tags: tags
  properties: {
    description: r.text
    severity: r.severity
    enabled: true
    scopes: [
      serverId
    ]
    evaluationFrequency: 'PT5M'
    windowSize: r.window
    autoMitigate: true
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          criterionType: 'StaticThresholdCriterion'
          name: r.name
          metricName: r.metric
          metricNamespace: 'Microsoft.DBforPostgreSQL/flexibleServers'
          operator: r.operator
          threshold: r.threshold
          timeAggregation: r.aggregation
        }
      ]
    }
    actions: [
      {
        actionGroupId: mail.id
      }
    ]
  }
}]

output rules array = [for r in rules: r.name]
