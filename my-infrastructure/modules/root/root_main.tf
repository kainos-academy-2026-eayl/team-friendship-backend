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

module "resource-group" {
  source              = "../resource-group"
  resource_group_name = "team-friendship-prod-rg"
  environment         = "dev"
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

data "azurerm_client_config" "current" {} # Retrieves information about the current Azure client (subscription, tenant, etc)

resource "azurerm_key_vault" "app" {
  name                = "team-friendship-prod-kv"
  resource_group_name = module.resource-group.resource_group_name
  location            = module.resource-group.location
  tenant_id           = data.azurerm_client_config.current.tenant_id

  sku_name                   = "standard" # Standard stock keeping unit tier
  rbac_authorization_enabled = true       # Enforces rbac
  soft_delete_retention_days = 90         # Deleted secrets are held for 90 days
  purge_protection_enabled   = true       # Prevents the kv from being purged during retention period
}

resource "azurerm_user_assigned_identity" "app" {
  name                = "team-friendship-prod-uami"
  resource_group_name = module.resource-group.resource_group_name
  location            = module.resource-group.location
}
