-- Run once only when TypeORM synchronize is disabled.
-- Additive: all existing research data remains intact.
ALTER TABLE `investment_cases`
  ADD COLUMN `valuation` json NULL,
  ADD COLUMN `events` json NULL,
  ADD COLUMN `history` json NULL;
