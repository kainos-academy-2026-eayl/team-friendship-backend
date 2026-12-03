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
    resource_name       = "team-friendship"
    key_vault_name      = "team-friendship-kv"
  }

  assert {
    condition     = module.resource-group.resource_group_name == "team-friendship-rg"
    error_message = "The dev resource group must use the supplied name."
  }

  assert {
    condition = (
      azurerm_key_vault.app.name == "team-friendship-kv" &&
      azurerm_user_assigned_identity.app.name == "team-friendship-uami" &&
      azurerm_container_app_environment.app.name == "team-friendship-container-app-env" &&
      azurerm_container_app.backend.name == "team-friendship-backend-ca" &&
      azurerm_container_app.frontend.name == "team-friendship-frontend-ca"
    )
    error_message = "Existing dev resource names must remain unchanged."
  }
}

run "test_resource_group" {
  command = plan

  variables {
    resource_group_name = "team-friendship-test-rg"
    resource_name       = "team-friendship-test"
    key_vault_name      = "friendship-test-kv-12345"
    db_name             = "app_test"
  }

  assert {
    condition     = module.resource-group.resource_group_name == "team-friendship-test-rg"
    error_message = "The test resource group must use the supplied name."
  }

  assert {
    condition = (
      azurerm_key_vault.app.name == "friendship-test-kv-12345" &&
      azurerm_user_assigned_identity.app.name == "team-friendship-test-uami" &&
      azurerm_container_app_environment.app.name == "team-friendship-test-container-app-env" &&
      azurerm_container_app.backend.name == "team-friendship-test-backend-ca" &&
      azurerm_container_app.frontend.name == "team-friendship-test-frontend-ca" &&
      azurerm_container_app.backend.template[0].container[1].env[2].value == "app_test"
    )
    error_message = "Test resources and database must use the supplied test settings."
  }
}
