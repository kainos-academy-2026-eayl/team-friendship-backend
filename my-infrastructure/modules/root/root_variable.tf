variable "resource_group_name" {
  description = "Name of the application resource group for this environment."
  type        = string
}

variable "resource_name" {
  description = "Prefix for application resource names."
  type        = string
  default     = "team-friendship"
}

variable "key_vault_name" {
  description = "Globally unique Azure Key Vault name for this environment."
  type        = string
}

variable "backend_image" {
  description = "Docker image for the backend container."
  type        = string
}

variable "frontend_image" {
  description = "Docker image for the frontend container."
  type        = string
}

variable "acr_login_server" {
  description = "Login server of the existing ACR."
  type        = string
}

variable "db_name" {
  description = "Name of the database inside the PostgreSQL flexible server."
  type        = string
  default     = "app_dev"
}
