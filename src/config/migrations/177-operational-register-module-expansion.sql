ALTER TABLE admin_operational_records
  DROP CONSTRAINT IF EXISTS admin_operational_records_module_key_check;

ALTER TABLE admin_operational_records
  ADD CONSTRAINT admin_operational_records_module_key_check CHECK (module_key IN (
    'franchise-royalties','supplier-compliance','supplier-rebates','retail-media','store-incidents',
    'employee-certifications','planogram-audits','shelf-availability','digital-shelf-labels','family-accounts',
    'b2b-consolidated-billing','cash-safe-deposits','product-regulatory-documents','recall-outreach',
    'omnichannel-returns','delivery-proof','supplier-otif','branch-utility-meters','equipment-service-sla','supplier-catalog-review',
    'referral-programs','gift-registries','salesman-commissions','product-catalog-syndication','product-content-validation',
    'courier-claims','courier-rate-cards','delivery-capacity','product-tax-mapping','loyalty-liabilities',
    'customer-retention','supplier-promo-funding','inventory-shrinkage-analysis','branch-margin-benchmarks',
    'quotation-conversions','label-sync-monitor','recall-execution','franchise-royalty-payments',
    'b2b-invoice-settlements','cash-deposit-settlements'
  ));
