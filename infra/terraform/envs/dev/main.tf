terraform {
  required_version = ">= 1.5.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

variable "aws_region" {
  type    = string
  default = "ap-south-1"
}

variable "environment" {
  type    = string
  default = "dev"
}

variable "project" {
  type    = string
  default = "lcm"
}

module "vpc" {
  source      = "../../modules/vpc"
  project     = var.project
  environment = var.environment
}

module "rds" {
  source         = "../../modules/rds"
  project        = var.project
  environment    = var.environment
  vpc_id         = module.vpc.vpc_id
  subnet_ids     = module.vpc.private_subnet_ids
  db_name        = "logistics"
  instance_class = "db.t4g.medium"
}

module "redis" {
  source      = "../../modules/redis"
  project     = var.project
  environment = var.environment
  vpc_id      = module.vpc.vpc_id
  subnet_ids  = module.vpc.private_subnet_ids
}

module "msk" {
  source      = "../../modules/msk"
  project     = var.project
  environment = var.environment
  vpc_id      = module.vpc.vpc_id
  subnet_ids  = module.vpc.private_subnet_ids
}

module "alb" {
  source            = "../../modules/alb"
  project           = var.project
  environment       = var.environment
  vpc_id            = module.vpc.vpc_id
  public_subnet_ids = module.vpc.public_subnet_ids
}

module "ecs" {
  source             = "../../modules/ecs"
  project            = var.project
  environment        = var.environment
  vpc_id             = module.vpc.vpc_id
  private_subnet_ids = module.vpc.private_subnet_ids
  crm_target_arn     = module.alb.crm_target_group_arn
  portal_target_arn  = module.alb.portal_target_group_arn
  database_url       = module.rds.proxy_connection_string
  redis_url          = module.redis.redis_url
  kafka_brokers      = module.msk.bootstrap_brokers
}

output "alb_dns_name" {
  value = module.alb.dns_name
}

output "rds_endpoint" {
  value     = module.rds.endpoint
  sensitive = true
}
