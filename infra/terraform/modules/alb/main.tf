variable "project" { type = string }
variable "environment" { type = string }
variable "vpc_id" { type = string }
variable "public_subnet_ids" { type = list(string) }

resource "aws_lb" "this" {
  name               = "${var.project}-${var.environment}-alb"
  internal           = false
  load_balancer_type = "application"
  subnets            = var.public_subnet_ids
}

resource "aws_lb_target_group" "crm" {
  name        = "${var.project}-${var.environment}-crm"
  port        = 8080
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"
  health_check {
    path = "/api/health"
  }
}

resource "aws_lb_target_group" "portal" {
  name        = "${var.project}-${var.environment}-portal"
  port        = 8081
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"
  health_check {
    path = "/api/health"
  }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.this.arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.crm.arn
  }
}

resource "aws_lb_listener_rule" "portal" {
  listener_arn = aws_lb_listener.http.arn
  priority     = 10
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.portal.arn
  }
  condition {
    path_pattern {
      values = ["/api/portal/*"]
    }
  }
}

output "dns_name" { value = aws_lb.this.dns_name }
output "crm_target_group_arn" { value = aws_lb_target_group.crm.arn }
output "portal_target_group_arn" { value = aws_lb_target_group.portal.arn }
