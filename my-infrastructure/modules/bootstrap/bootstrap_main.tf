terraform {
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
}

provider "azurerm" {
  features {}
}

resource "azurerm_resource_group" "tfstate" {
  name     = "team-friendship-tfstate-rg"
  location = "UK South"
}

resource "azurerm_resource_group" "prod_tfstate" {
  name     = "team-friendship-prod-tfstate-rg"
  location = "UK South"
}

resource "azurerm_storage_account" "tfstate" {
  name                     = var.tfstate.name # must be globally unique
  resource_group_name      = var.tfstate.name
  location                 = var.tfstate.location
  account_tier             = "Standard"
  account_replication_type = "LRS"

  lifecycle {
    prevent_destroy = true
  }
}

resource "azurerm_storage_container" "tfstate" {
  name                  = var.tfstate.container_name
  storage_account_id    = azurerm_storage_account.tfstate.id
  container_access_type = "private"
}

resource "azurerm_storage_account_queue_properties" "tfstate" {
  storage_account_id = azurerm_storage_account.tfstate.id

  # Configure logging for the storage account queue
  logging {
    version               = "1.0"
    read                  = true
    write                 = true
    delete                = true
    retention_policy_days = 30
  }
}
