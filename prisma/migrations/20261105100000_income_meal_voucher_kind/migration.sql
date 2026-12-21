-- Spec 107: o VA/VR recebido passa a ser uma entrada do mês, com tipo. Um valor novo do
-- enum não pode ser usado na transação que o cria; a conversão dos dados está na
-- migração seguinte (20261105100100_income_net_per_payslip).
ALTER TYPE "IncomeEntryKind" ADD VALUE IF NOT EXISTS 'MEAL_VOUCHER';
