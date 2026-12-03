terraform {
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm" # official Azure provider
      version = "~> 4.0"            # any 4.x release
    }
  }
  backend "azurerm" {
    resource_group_name  = "team-friendship-tfstate-rg"
    storage_account_name = "teamfriendshiptfstate"
    container_name       = "tfstate"
    key                  = "root.terraform.tfstate"
  }
}

provider "azurerm" {
  features {}
}

moved {
  from = azurerm_user_assigned_identity.app
  to   = azurerm_user_assigned_identity.app[0]
}

module "resource-group" {
  source              = "../resource-group"
  resource_group_name = var.resource_group_name
  environment         = var.environment
}

data "azurerm_client_config" "tf-current" {} # Retrieves information about the current Azure client (subscription, tenant, etc)

resource "azurerm_key_vault" "app" {
  name                = var.key_vault_name
  resource_group_name = module.resource-group.resource_group_name
  location            = module.resource-group.location
  tenant_id           = data.azurerm_client_config.tf-current.tenant_id

  sku_name                   = "standard" # Standard stock keeping unit tier
  rbac_authorization_enabled = true       # Enforces rbac
  soft_delete_retention_days = 90         # Deleted secrets are held for 90 days
  purge_protection_enabled   = true       # Prevents the kv from being purged during retention period
}

resource "azurerm_user_assigned_identity" "app" {
  count               = 1
  name                = var.identity_name
  resource_group_name = module.resource-group.resource_group_name
  location            = module.resource-group.location
}

resource "azurerm_container_app_environment" "app" {
  name                = var.environment == "dev" ? "team-friendship-container-app-env" : var.environment
  resource_group_name = module.resource-group.resource_group_name
  location            = module.resource-group.location
  workload_profile {
    name                  = "Consumption"
    workload_profile_type = "Consumption"
  }
}

# backend container app

resource "azurerm_container_app" "backend" {
  count                        = var.enable_app_stack ? 1 : 0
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
    identity_ids = [azurerm_user_assigned_identity.app[0].id]
  }

  registry {
    server   = var.acr_login_server
    identity = azurerm_user_assigned_identity.app[0].id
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
    identity            = azurerm_user_assigned_identity.app[0].id
  }

  secret {
    name                = "database-url-ref"
    key_vault_secret_id = "${azurerm_key_vault.app.vault_uri}secrets/DATABASE-URL"
    identity            = azurerm_user_assigned_identity.app[0].id
  }

  secret {
    name                = "postgres-user"
    key_vault_secret_id = "${azurerm_key_vault.app.vault_uri}secrets/POSTGRES-USER"
    identity            = azurerm_user_assigned_identity.app[0].id
  }

  secret {
    name                = "postgres-password"
    key_vault_secret_id = "${azurerm_key_vault.app.vault_uri}secrets/POSTGRES-PASSWORD"
    identity            = azurerm_user_assigned_identity.app[0].id
  }
}

# frontend container app

resource "azurerm_container_app" "frontend" {
  count                        = var.enable_app_stack ? 1 : 0
  name                         = "team-friendship-frontend-ca"
  resource_group_name          = module.resource-group.resource_group_name
  container_app_environment_id = azurerm_container_app_environment.app.id
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.app[0].id]
  }

  registry {
    server   = var.acr_login_server
    identity = azurerm_user_assigned_identity.app[0].id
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
        value = "https://${azurerm_container_app.backend[0].ingress[0].fqdn}"
      }
    }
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
  count                      = var.enable_app_stack ? 1 : 0
  name                       = "diag-container-app-env-to-law"
  target_resource_id         = azurerm_container_app_environment.app.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.law.id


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
  count                      = var.enable_app_stack ? 1 : 0
  name                       = "diag-fe-container-app-to-law"
  target_resource_id         = azurerm_container_app.frontend[0].id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.law.id

  # Send metrics
  enabled_metric {
    category = "AllMetrics"
  }
}

# Configure diagnostic settings to send logs to the workspace
resource "azurerm_monitor_diagnostic_setting" "container_app" {
  count                      = var.enable_app_stack ? 1 : 0
  name                       = "diag-be-container-app-to-law"
  target_resource_id         = azurerm_container_app.backend.id
  log_analytics_workspace_id = azurerm_log_analytics_workspace.law.id

  # Send metrics
  enabled_metric {
    category = "AllMetrics"
  }
}

# creating azure workbook

resource "azurerm_application_insights_workbook" "monitoring" {
  name                = "85b3e8bb-fc93-40be-83f2-98f6bec18ba0"
  resource_group_name = module.resource-group.resource_group_name
  location            = module.resource-group.location
  display_name        = "tf-dev-monitoring"
  source_id           = lower(azurerm_log_analytics_workspace.law.id)

  data_json = templatefile("../monitering/workbook.json", {
    log_analytics_workspace_id = lower(azurerm_log_analytics_workspace.law.id)
    fallbackResourceIds        = [lower(azurerm_log_analytics_workspace.law.id)]
  })

  tags = {
    "hidden-link:${lower(azurerm_log_analytics_workspace.law.id)}" = "Resource"
  }
}

# monitering and alerts
# create action group for alerts
resource "azurerm_monitor_action_group" "main" {
  name                = "team-friendship-alerts"
  resource_group_name = module.resource-group.resource_group_name
  short_name          = "tf-alerts"

  email_receiver {
    name          = "team-email"
    email_address = "eva.rouffet@kainos.com"
  }
}

#set up alert for total collisions going above 15
resource "azurerm_monitor_metric_alert" "azure_monitor_collisions" {
  name                = "azure_monitor_collisions"
  resource_group_name = module.resource-group.resource_group_name
  scopes              = [azurerm_log_analytics_workspace.law.id]

  criteria {
    metric_namespace = "microsoft.operationalinsights/workspaces"
    metric_name      = "Total Collisions"
    aggregation      = "Average"
    operator         = ">"
    threshold        = 15
  }

  action {
    action_group_id = azurerm_monitor_action_group.main.id
  }
}

#set up alert for events going above 5 - used to test alerting mechanism
resource "azurerm_monitor_metric_alert" "azure_monitor_events" {
  name                = "azure_monitor_events"
  resource_group_name = module.resource-group.resource_group_name
  scopes              = [azurerm_log_analytics_workspace.law.id]

  criteria {
    metric_namespace = "microsoft.operationalinsights/workspaces"
    metric_name      = "ExportFailed"
    aggregation      = "Total(sum)"
    operator         = ">"
    threshold        = 5
  }

  action {
    action_group_id = azurerm_monitor_action_group.main.id
  }
}
