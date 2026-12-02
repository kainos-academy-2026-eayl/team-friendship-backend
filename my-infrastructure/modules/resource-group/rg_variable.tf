variable "resource_group_name" {
  description = "Name of the resource group to deploy into." # shown in prompts and docs
  type        = string                                       # plain text value
  default     = "team-friendship-rg"
}

variable "environment" {
  description = "Deployment environment (e.g., dev, staging, prod)." # shown in prompts and docs
  type        = string                                               # plain text value
  default     = "dev"
}

variable "resource_group_test" {
  description = "Name of the resource group to deploy into for the test environment." # shown in prompts and docs
  type        = string                                                                       # plain text value
  default     = "team-friendship-test-rg"
}
