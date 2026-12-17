-- Run once when TypeORM synchronize is disabled.
ALTER TABLE `investment_cases`
  ADD COLUMN `operatingMetrics` json NULL;
