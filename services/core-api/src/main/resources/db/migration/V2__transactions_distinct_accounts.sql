-- Enforce ledger integrity: a transaction cannot transfer funds to the same account.
ALTER TABLE transactions
    ADD CONSTRAINT chk_transactions_distinct_accounts
    CHECK (sender_account_id <> receiver_account_id);
