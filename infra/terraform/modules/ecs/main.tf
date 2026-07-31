variable "project" { type = string }
variable "environment" { type = string }
variable "vpc_id" { type = string }
variable "private_subnet_ids" { type = list(string) }
variable "crm_target_arn" { type = string }
variable "portal_target_arn" { type = string }
variable "database_url" {
  type      = string
  sensitive = true
}
variable "redis_url" { type = string }
variable "kafka_brokers" { type = string }

resource "aws_ecs_cluster" "this" {
  name = "${var.project}-${var.environment}"
}

resource "aws_cloudwatch_log_group" "crm" {
  name              = "/ecs/${var.project}-${var.environment}/crm-api"
  retention_in_days = 30
}

resource "aws_ecs_task_definition" "crm" {
  family                   = "${var.project}-${var.environment}-crm-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "512"
  memory                   = "1024"
  execution_role_arn       = aws_iam_role.exec.arn
  container_definitions = jsonencode([
    {
      name      = "crm-api"
      image     = "${var.project}/crm-api:latest"
      essential = true
      portMappings = [{ containerPort = 8080, protocol = "tcp" }]
      environment = [
        { name = "PORT", value = "8080" },
        { name = "ENVIRONMENT", value = var.environment },
        { name = "DATABASE_URL", value = var.database_url },
        { name = "REDIS_URL", value = var.redis_url },
        { name = "KAFKA_BROKERS", value = var.kafka_brokers },
        { name = "RUN_MIGRATIONS", value = "true" }
      ]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.crm.name
          awslogs-region        = "ap-south-1"
          awslogs-stream-prefix = "crm"
        }
      }
    }
  ])
}

resource "aws_iam_role" "exec" {
  name = "${var.project}-${var.environment}-ecs-exec"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "exec" {
  role       = aws_iam_role.exec.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_ecs_service" "crm" {
  name            = "crm-api"
  cluster         = aws_ecs_cluster.this.id
  task_definition = aws_ecs_task_definition.crm.arn
  desired_count   = 1
  launch_type     = "FARGATE"
  network_configuration {
    subnets          = var.private_subnet_ids
    assign_public_ip = false
  }
  load_balancer {
    target_group_arn = var.crm_target_arn
    container_name   = "crm-api"
    container_port   = 8080
  }
}

resource "aws_ecs_task_definition" "migrate" {
  family                   = "${var.project}-${var.environment}-lcm-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "256"
  memory                   = "512"
  execution_role_arn       = aws_iam_role.exec.arn
  container_definitions = jsonencode([
    {
      name      = "lcm-migrate"
      image     = "${var.project}/lcm-migrate:latest"
      essential = true
      command   = ["run"]
      environment = [
        { name = "DATABASE_DIRECT_URL", value = var.database_url },
        { name = "ENVIRONMENT", value = var.environment }
      ]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.crm.name
          awslogs-region        = "ap-south-1"
          awslogs-stream-prefix = "migrate"
        }
      }
    }
  ])
}

# Run migrate task before rolling crm-api desired_count updates (CI/CD step).
output "migrate_task_family" { value = aws_ecs_task_definition.migrate.family }
output "cluster_name" { value = aws_ecs_cluster.this.name }
output "portal_target_placeholder" { value = var.portal_target_arn }
