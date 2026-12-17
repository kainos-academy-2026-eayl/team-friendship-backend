terraform {
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }

  backend "azurerm" {}
}

provider "azurerm" {
  features {}
}

module "resource-group" {
  source              = "../resource-group"
  resource_group_name = var.resource_group_name
  environment         = var.environment
}

data "azurerm_client_config" "current" {}

resource "azurerm_key_vault" "app" {
  name                       = var.key_vault_name
  resource_group_name        = module.resource-group.resource_group_name
  location                   = module.resource-group.location
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  soft_delete_retention_days = 90
  purge_protection_enabled   = true
}

resource "azurerm_user_assigned_identity" "app" {
  name                = var.identity_name
  resource_group_name = module.resource-group.resource_group_name
  location            = module.resource-group.location
}

resource "azurerm_container_app_environment" "app" {
  name                = var.environment == "dev" ? "team-friendship-container-app-env" : var.environment
  resource_group_name = module.resource-group.resource_group_name
  location            = module.resource-group.location
  logs_destination    = "azure-monitor"
  workload_profile {
    name                  = "Consumption"
    workload_profile_type = "Consumption"
  }
}

# backend container app

resource "azurerm_container_app" "backend" {
  name                         = "team-friendship-backend-ca"
  resource_group_name          = module.resource-group.resource_group_name
  container_app_environment_id = azurerm_container_app_environment.app.id
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"
  ingress {
    external_enabled = false
    target_port      = 3000
    traffic_weight {

      latest_revision = true
      percentage      = 100
    }
  }

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.app.id]
  }

  registry {
    server   = var.acr_login_server
    identity = azurerm_user_assigned_identity.app.id
  }

  template {
    min_replicas = 1
    max_replicas = 1

    container {
      name   = "team-friendship-backend-container"
      image  = var.backend_image
      cpu    = 0.5
      memory = "1Gi"

      env {
        name  = "PORT"
        value = 3000
      }
      env {
        name  = "HOST"
        value = "0.0.0.0"
      }
      env {
        name        = "JWT_ACCESS_SECRET"
        secret_name = "jwt-access-secret-ref"
      }
      env {
        name        = "DATABASE_URL"
        secret_name = "database-url-ref"
      }
      env {
        name        = "CARD_ENCRYPTION_KEY"
        secret_name = "card-encryption-key-ref"
      }
    }

    container {
      name   = "postgres"
      image  = "postgres:17-alpine"
      cpu    = 0.5
      memory = "1Gi"

      env {
        name        = "POSTGRES_USER"
        secret_name = "postgres-user"
      }

      env {
        name        = "POSTGRES_PASSWORD"
        secret_name = "postgres-password"
      }

      env {
        name  = "POSTGRES_DB"
        value = var.db_name
      }

    }
  }

  secret {
    name                = "jwt-access-secret-ref"
    key_vault_secret_id = "${azurerm_key_vault.app.vault_uri}secrets/JWT-ACCESS-SECRET"
    identity            = azurerm_user_assigned_identity.app.id
  }

  secret {
    name                = "database-url-ref"
    key_vault_secret_id = "${azurerm_key_vault.app.vault_uri}secrets/DATABASE-URL"
    identity            = azurerm_user_assigned_identity.app.id
  }
  secret {
    name                = "card-encryption-key-ref"
    key_vault_secret_id = "${azurerm_key_vault.app.vault_uri}secrets/CARD-ENCRYPTION-KEY"
    identity            = azurerm_user_assigned_identity.app.id
  }

  secret {
    name                = "postgres-user"
    key_vault_secret_id = "${azurerm_key_vault.app.vault_uri}secrets/POSTGRES-USER"
    identity            = azurerm_user_assigned_identity.app.id
  }

  secret {
    name                = "postgres-password"
    key_vault_secret_id = "${azurerm_key_vault.app.vault_uri}secrets/POSTGRES-PASSWORD"
    identity            = azurerm_user_assigned_identity.app.id
  }
}

# frontend container app

resource "azurerm_container_app" "frontend" {
  name                         = "team-friendship-frontend-ca"
  resource_group_name          = module.resource-group.resource_group_name
  container_app_environment_id = azurerm_container_app_environment.app.id
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.app.id]
  }

  registry {
    server   = var.acr_login_server
    identity = azurerm_user_assigned_identity.app.id
  }

  ingress {
    external_enabled = true
    target_port      = 8000

    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = 1
    max_replicas = 1

    container {
      name   = "team-friendship-frontend-container"
      image  = var.frontend_image
      cpu    = 0.5
      memory = "1Gi"

      env {
        name  = "PORT"
        value = 8000
      }
      env {
        name  = "HOST"
        value = "0.0.0.0"
      }
      env {
        name  = "BACKEND_URL"
        value = "https://${azurerm_container_app.backend.ingress[0].fqdn}"
      }
      env {
        name        = "CSRF_SECRET"
        secret_name = "csrf-secret-ref"
      }
    }
  }

  secret {
    name                = "csrf-secret-ref"
    key_vault_secret_id = "${azurerm_key_vault.app.vault_uri}secrets/CSRF-SECRET"
    identity            = azurerm_user_assigned_identity.app.id
  }
}

# Create Azure log analytics workspace
resource "azurerm_log_analytics_workspace" "law" {
  name                = "tfriendship-log-analytics-w"
  location            = module.resource-group.location
  resource_group_name = module.resource-group.resource_group_name
  #standard pay as you go tier
  sku               = "PerGB2018"
  retention_in_days = 30
}

# Configure diagnostic settings to send logs to the workspace
#ContainerAppConsoleLogs — application stdout and stderr.
#ContainerAppSystemLogs — platform and revision events.
#ContainerAppHTTPLogs — ingress HTTP logs.

resource "azurerm_monitor_diagnostic_setting" "container-app-env" {
  name                           = "diag-backend-container-app-to-law"
  target_resource_id             = azurerm_container_app_environment.app.id
  log_analytics_workspace_id     = azurerm_log_analytics_workspace.law.id
  log_analytics_destination_type = "Dedicated"


  # Send audit events
  enabled_log {
    category = "ContainerAppConsoleLogs"
  }
  enabled_log {
    category = "ContainerAppHTTPLogs"
  }
  enabled_log {
    category = "ContainerAppSystemLogs"
  }

  # Send metrics
  enabled_metric {
    category = "AllMetrics"
  }
}

# Configure diagnostic settings to send logs to the workspace
resource "azurerm_monitor_diagnostic_setting" "fe-container-app" {
  name                           = "diag-fe-container-app-to-law"
  target_resource_id             = azurerm_container_app.frontend.id
  log_analytics_workspace_id     = azurerm_log_analytics_workspace.law.id
  log_analytics_destination_type = "Dedicated"

  # Send all metrics
  enabled_metric {
    category = "AllMetrics"
  }
}

# Configure diagnostic settings to send logs to the workspace
resource "azurerm_monitor_diagnostic_setting" "container_app" {
  name                           = "diag-container-app-to-law"
  target_resource_id             = azurerm_container_app.backend.id
  log_analytics_workspace_id     = azurerm_log_analytics_workspace.law.id
  log_analytics_destination_type = "Dedicated"

  # Send all metrics
  enabled_metric {
    category = "AllMetrics"
  }
}

# creating azure workbook
resource "azurerm_application_insights_workbook" "monitoring" {
  name                = "85b3e8bb-fc93-40be-83f2-98f6bec18ba0"
  resource_group_name = module.resource-group.resource_group_name
  location            = module.resource-group.location
  display_name        = "tf-${var.environment}-monitoring"
  source_id           = lower(azurerm_log_analytics_workspace.law.id)

  # calls on the template in monitering folder
  data_json = templatefile("${path.module}/../monitering/workbook.json", {
    log_analytics_workspace_id = lower(azurerm_log_analytics_workspace.law.id)
  })

  # apply tags for hidden link to the log analytics workspace
  tags = {
    "hidden-link:${lower(azurerm_log_analytics_workspace.law.id)}" = "Resource"
  }
}

# monitering and alerts
# create action group for alerts
# the action group does the actions when the criteria that defines alerts are met
resource "azurerm_monitor_action_group" "main" {
  name                = "team-friendship-alerts"
  resource_group_name = module.resource-group.resource_group_name
  short_name          = "tf-alerts"

  email_receiver {
    name          = "team-email"
    email_address = "eva.rouffet@kainos.com"
  }
}

# Application Insights for monitoring
resource "azurerm_application_insights" "monitoring" {
  name                = "tf-${var.environment}-monitoring"
  location            = module.resource-group.location
  resource_group_name = module.resource-group.resource_group_name
  workspace_id        = azurerm_log_analytics_workspace.law.id
  application_type    = "web"
}

# Frontend availability test using Appl Insights standard web test
resource "azurerm_application_insights_standard_web_test" "frontend" {
  name                    = "tf-${var.environment}-frontend-availability"
  location                = module.resource-group.location
  resource_group_name     = module.resource-group.resource_group_name
  application_insights_id = azurerm_application_insights.monitoring.id
  # locations the test runs from 
  geo_locations = ["emea-gb-db3-azr", "emea-nl-ams-azr", "emea-fr-pra-edge", "us-va-ash-azr", "us-il-ch1-azr"]
  frequency     = 300
  timeout       = 30
  retry_enabled = true
  enabled       = true

  request {
    url                              = "https://${azurerm_container_app.frontend.ingress[0].fqdn}/home"
    parse_dependent_requests_enabled = false
  }

  validation_rules {
    expected_status_code = 200
    ssl_check_enabled    = true
  }
}

locals {
  monitored_apps = {
    frontend = azurerm_container_app.frontend.id
    backend  = azurerm_container_app.backend.id
  }
}

# metric alerts - structure in README

resource "azurerm_monitor_metric_alert" "frontend_availability" {
  name                = "tf-${var.environment}-frontend-unavailable"
  resource_group_name = module.resource-group.resource_group_name
  scopes              = [azurerm_application_insights_standard_web_test.frontend.id, azurerm_application_insights.monitoring.id]
  description         = "Frontend availability test - if it has failed from at least three locations."

  # decides when the frontend alert will happen based on defined criterai
  application_insights_web_test_location_availability_criteria {
    web_test_id  = azurerm_application_insights_standard_web_test.frontend.id
    component_id = azurerm_application_insights.monitoring.id
    # defines it as 3 failed connections from different locations
    failed_location_count = 3
  }
  action {
    # the action that is taken when the availability cruteria is met
    action_group_id = azurerm_monitor_action_group.main.id
  }
}

resource "azurerm_monitor_metric_alert" "http_errors_5xx" {
  for_each            = local.monitored_apps
  name                = "tf-${var.environment}-${each.key}-http-5xx"
  resource_group_name = module.resource-group.resource_group_name
  scopes              = [each.value]
  description         = "Alert for if there are more than five HTTP 5xx responses in five minutes."

  criteria {
    metric_namespace = "Microsoft.App/containerApps"
    metric_name      = "Requests"
    aggregation      = "Total"
    operator         = "GreaterThan"
    threshold        = 5

    # filters out everything but 5xx requests - request reaches server but couldn't complete it
    dimension {
      name     = "statusCodeCategory"
      operator = "Include"
      values   = ["5xx"]
    }
  }

  action {
    action_group_id = azurerm_monitor_action_group.main.id
  }
}

resource "azurerm_monitor_metric_alert" "http_errors_4xx" {
  for_each            = local.monitored_apps
  name                = "tf-${var.environment}-${each.key}-http-4xx"
  resource_group_name = module.resource-group.resource_group_name
  scopes              = [each.value]
  description         = "Alert for if there are more than five HTTP 4xx responses in five minutes."

  criteria {
    metric_namespace = "Microsoft.App/containerApps"
    metric_name      = "Requests"
    aggregation      = "Total"
    operator         = "GreaterThan"
    threshold        = 5

    # filters out everything but 4xx requests - request reaches server but couldn't complete it
    dimension {
      name     = "statusCodeCategory"
      operator = "Include"
      values   = ["4xx"]
    }
  }

  action {
    action_group_id = azurerm_monitor_action_group.main.id
  }
}

resource "azurerm_monitor_metric_alert" "cpu_usage" {
  for_each = local.monitored_apps

  name                = "tf-${var.environment}-${each.key}-high-cpu"
  resource_group_name = module.resource-group.resource_group_name
  scopes              = [each.value]
  description         = "Average CPU usage is bigger than 85 percent for 5 min."

  criteria {
    metric_namespace = "Microsoft.App/containerApps"
    metric_name      = "CpuPercentage"
    aggregation      = "Average"
    operator         = "GreaterThan"
    threshold        = 85
  }

  action {
    action_group_id = azurerm_monitor_action_group.main.id
  }
}

resource "azurerm_monitor_metric_alert" "memory_usage" {
  for_each            = local.monitored_apps
  name                = "tf-${var.environment}-${each.key}-high-memory"
  resource_group_name = module.resource-group.resource_group_name
  scopes              = [each.value]
  description         = "Average memory usage exceeds 85 percent for five minutes."

  criteria {
    metric_namespace = "Microsoft.App/containerApps"
    metric_name      = "MemoryPercentage"
    aggregation      = "Average"
    operator         = "GreaterThan"
    threshold        = 85
  }

  action {
    action_group_id = azurerm_monitor_action_group.main.id
  }
}

resource "azurerm_postgresql_flexible_server" "test" {
  count = var.enable_test_postgres ? 1 : 0

  name                = "team-friendship-test-postgres"
  resource_group_name = module.resource-group.resource_group_name
  location            = module.resource-group.location
  zone = "1"
  version              = "17"
  sku_name             = "B_Standard_B1ms"
  storage_mb           = 32768
  administrator_login  = "pgadminuser"
  administrator_password = var.postgres_admin_password

  public_network_access_enabled = true
}

resource "azurerm_postgresql_flexible_server_firewall_rule" "test" {
  count = var.enable_test_postgres ? 1 : 0

  name             = "allow-my-ip"
  server_id        = azurerm_postgresql_flexible_server.test[0].id
  start_ip_address = "62.254.63.50"
  end_ip_address   = "62.254.63.50"
}

resource "azurerm_postgresql_flexible_server_firewall_rule" "test_backend" {
  for_each = var.enable_test_postgres ? toset([
    "172.187.108.29",
    "131.145.77.80",
    "20.26.168.193",
    "74.177.194.10",
    "4.158.152.6",
    "172.166.14.14",
    "4.250.91.148",
    "4.250.91.170",
    "4.250.91.188",
    "20.26.60.83",
    "20.26.144.50",
    "20.26.250.99",
  ]) : toset([])

  name             = "allow-backend-${replace(each.value, ".", "-")}"
  server_id        = azurerm_postgresql_flexible_server.test[0].id
  start_ip_address = each.value
  end_ip_address   = each.value
}

resource "azurerm_postgresql_flexible_server_database" "test" {
  count = var.enable_test_postgres ? 1 : 0

  name      = var.db_name
  server_id = azurerm_postgresql_flexible_server.test[0].id
  charset   = "UTF8"
  collation = "en_US.utf8"
}
### send blob and queue logs to Log Analytics workspace
data "azurerm_storage_account" "tfstate" {
  name                = "teamfriendshiptfstate"
  resource_group_name = "team-friendship-tfstate-rg"
}

resource "azurerm_monitor_diagnostic_setting" "tfstate_blob" {
  name                           = "tfstate-${var.environment}-blob-logs"
  target_resource_id             = "${data.azurerm_storage_account.tfstate.id}/blobServices/default"
  log_analytics_workspace_id     = azurerm_log_analytics_workspace.law.id
  log_analytics_destination_type = "Dedicated"

  enabled_log {
    category = "StorageRead"
  }

  enabled_log {
    category = "StorageWrite"
  }

  enabled_log {
    category = "StorageDelete"
  }
}

# queue logging to detect unexpected storage account access
resource "azurerm_monitor_diagnostic_setting" "tfstate_queue" {
  name                           = "tfstate-${var.environment}-queue-logs"
  target_resource_id             = "${data.azurerm_storage_account.tfstate.id}/queueServices/default"
  log_analytics_workspace_id     = azurerm_log_analytics_workspace.law.id
  log_analytics_destination_type = "Dedicated"

  enabled_log {
    category = "StorageRead"
  }

  enabled_log {
    category = "StorageWrite"
  }

  enabled_log {
    category = "StorageDelete"
  }
}
