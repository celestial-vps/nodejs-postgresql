ALTER TABLE cashier_shifts
  ADD COLUMN cash_denominations jsonb
    CHECK (
      cash_denominations IS NULL OR (
        jsonb_typeof(cash_denominations) = 'array'
        AND jsonb_array_length(cash_denominations) BETWEEN 1 AND 10
      )
    );
