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
    'b2b-invoice-settlements','cash-deposit-settlements',
    'b2b-contract-pricing','sales-territory-quotas','bundle-margin-simulations','supplier-leadtime-moq',
    'replenishment-simulations','channel-content-health','marketplace-commission-reconciliation','tax-invoice-export-reconciliation',
    'return-risk-reviews','gift-registry-progress','referral-payout-reconciliation','courier-route-sla',
    'supplier-statement-matching','blind-cash-counts','promotion-cannibalization','loyalty-expiry-forecast',
    'branch-labor-planning','product-recall-traceback','branch-launch-readiness','product-substitution-approvals',
    'vendor-bank-change-verifications','b2b-credit-limit-reviews','customer-payment-promises','payment-gateway-fee-reconciliation',
    'supplier-quality-corrective-actions','cold-chain-excursion-response','expiry-markdown-approvals','pos-price-override-reviews',
    'offline-sales-sync-reconciliation','customer-consent-suppression-audits','employee-credential-renewals','assortment-coverage-reviews',
    'basket-analysis-reports','branch-opening-checklists','store-accessibility-inspections','packaging-compliance-reports',
    'warranty-claim-triage','supplier-scorecard-reviews','cash-variance-investigations','product-margin-exception-reviews',
    'supplier-onboarding-due-diligence','purchase-price-variance-reviews','inbound-receiving-discrepancies','warehouse-slotting-reviews',
    'cycle-count-variance-investigations','interbranch-transfer-exceptions','aged-inventory-disposition','out-of-stock-lost-sales',
    'shelf-replenishment-verifications','click-collect-readiness','failed-delivery-redelivery','customer-complaint-root-cause',
    'refund-payment-reconciliation','promotion-eligibility-audits','promotion-accrual-close','branch-lease-obligations',
    'equipment-downtime-incidents','workforce-training-completion','data-retention-deletion-verifications','privileged-access-recertifications',
    'supplier-invoice-dispute-resolutions','supplier-early-payment-discounts','supplier-debit-note-claims','procurement-contract-renewals',
    'warehouse-putaway-verifications','fefo-compliance-audits','transfer-cost-allocations','order-cancellation-recovery',
    'split-shipment-controls','pickup-no-show-resolutions','delivery-preference-exceptions','reservation-conflict-reviews',
    'promotion-post-campaign-reviews','loyalty-redemption-exceptions','customer-duplicate-merge-reviews','employee-overtime-approvals',
    'contractor-invoice-validations','store-emergency-drills','branch-pest-control-logs','food-safety-allergen-audits'
  ));
