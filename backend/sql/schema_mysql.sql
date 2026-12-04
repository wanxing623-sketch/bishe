-- =====================================================================
-- 知鲜 · MySQL 8 建表脚本（阶段一：用户系统与健康档案）
-- 开发期由 SQLAlchemy 自动建表；本脚本用于 MySQL 部署与论文附录
-- =====================================================================

CREATE DATABASE IF NOT EXISTS `zhixian`
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE `zhixian`;

-- ---------------------------------------------------------------------
-- 用户
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `user` (
  `id`            INT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '主键',
  `username`      VARCHAR(32)  NOT NULL                COMMENT '登录名，唯一',
  `password_hash` VARCHAR(255) NOT NULL                COMMENT 'PBKDF2-SHA256 哈希',
  `nickname`      VARCHAR(32)  NOT NULL DEFAULT ''     COMMENT '昵称',
  `last_login_at` DATETIME     NULL                    COMMENT '最近登录',
  `created_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_user_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户账号';

-- ---------------------------------------------------------------------
-- 健康档案（每人一条）
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `health_profile` (
  `id`             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`        INT UNSIGNED NOT NULL                COMMENT '所属用户',
  `age`            SMALLINT UNSIGNED NOT NULL           COMMENT '年龄',
  `gender`         VARCHAR(10)  NOT NULL                COMMENT 'male/female',
  `height_cm`      DECIMAL(5,1) NOT NULL                COMMENT '身高 cm',
  `weight_kg`      DECIMAL(5,1) NOT NULL                COMMENT '体重 kg',
  `goal`           VARCHAR(16)  NOT NULL DEFAULT 'maintain'
                   COMMENT 'lose_fat/gain_muscle/maintain/control_sugar/balance',
  `activity_level` VARCHAR(16)  NOT NULL DEFAULT 'light'
                   COMMENT 'sedentary/light/moderate/high',
  `allergies`      VARCHAR(200) NOT NULL DEFAULT ''     COMMENT '过敏与忌口，逗号分隔',
  `taste_prefs`    VARCHAR(200) NOT NULL DEFAULT ''     COMMENT '口味偏好',
  `created_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_profile_user` (`user_id`),
  CONSTRAINT `fk_profile_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='健康档案与营养目标计算依据';

-- ---------------------------------------------------------------------
-- 后续模块预留（阶段二起启用，此处仅记录结构约定）
-- ---------------------------------------------------------------------
-- detection_record (user_id, image_path, ingredient, part, freshness_level,
--                   confidence, defects_json, created_at)
-- inventory_item   (user_id, name, category, quantity, unit, purchased_at,
--                   shelf_life_days, status, created_at)
-- waste_record     (user_id, name, category, quantity, est_amount, reason, created_at)
-- meal_record      (user_id, recipe_id, kcal, protein_g, fat_g, carbs_g, created_at)
