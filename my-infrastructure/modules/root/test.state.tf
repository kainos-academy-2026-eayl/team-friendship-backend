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
  name     = "team-friendship-test-tfstate-rg"
  location = "UK South"
}

resource "azurerm_storage_account" "tfstate" {
  name                     = "teamfriendshiptesttfstate" # must be globally unique
  resource_group_name      = azurerm_resource_group.tfstate.name
  location                 = azurerm_resource_group.tfstate.location
  account_tier             = "Standard"
  account_replication_type = "LRS"

  lifecycle {
    prevent_destroy = true
  }
}

resource "azurerm_storage_container" "tfstate" {
  name                  = "testtfstate"
  storage_account_id    = azurerm_storage_account.tfstate.id
  container_access_type = "private"
}
