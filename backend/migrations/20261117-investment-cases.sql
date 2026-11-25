-- Additive migration for environments where TypeORM synchronize is disabled.
CREATE TABLE IF NOT EXISTS `investment_cases` (
  `id` int NOT NULL AUTO_INCREMENT,
  `userId` int NOT NULL,
  `symbol` varchar(20) NOT NULL,
  `stage` varchar(20) NOT NULL DEFAULT 'watching',
  `data` json NOT NULL,
  `version` int NOT NULL DEFAULT 1,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `IDX_investment_cases_user_symbol` (`userId`, `symbol`)
) ENGINE=InnoDB;
