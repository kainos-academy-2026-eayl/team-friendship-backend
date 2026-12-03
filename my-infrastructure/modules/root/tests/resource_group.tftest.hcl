mock_provider "azurerm" {
  mock_data "azurerm_client_config" {
    defaults = {
      tenant_id = "00000000-0000-0000-0000-000000000000"
    }
  }
}

variables {
  acr_login_server = "example.azurecr.io"
  backend_image    = "example.azurecr.io/backend:latest"
  frontend_image   = "example.azurecr.io/frontend:latest"
}

run "dev_resource_group" {
  command = plan

  variables {
    resource_group_name = "team-friendship-rg"
  }

  assert {
    condition     = module.resource-group.resource_group_name == "team-friendship-rg"
    error_message = "The dev resource group must use the supplied name."
  }
}

run "test_resource_group" {
  command = plan

  variables {
    resource_group_name = "team-friendship-test-rg"
  }

  assert {
    condition     = module.resource-group.resource_group_name == "team-friendship-test-rg"
    error_message = "The test resource group must use the supplied name."
  }
}
