import { schedule } from 'node-cron';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { inventoryPlanningService } from './inventory-planning-service.js';

export function createInventoryReservationMaintenanceJob({
  service = inventoryPlanningService,
  cronExpression = config.inventoryReservationMaintenance.cron,
  timezone = config.inventoryReservationMaintenance.timezone,
  log = logger
} = {}) {
  async function run() {
    const expired = await service.expireReservations();
    const allocation = await service.allocateAvailableBackorders();
    const result = { expired: expired.length, allocated: allocation.allocated.length, blockedByStock: allocation.blockedByStock };
    log.info(result, 'inventory reservation maintenance completed');
    return result;
  }

  return {
    run,
    start() {
      return schedule(cronExpression, () => {
        void run().catch((error) => {
          log.error({ err: error }, 'inventory reservation maintenance failed');
        });
      }, { timezone, noOverlap: true });
    }
  };
}

export function createConfiguredInventoryReservationMaintenanceCron() {
  if (!config.inventoryReservationMaintenance.enabled) return null;
  return createInventoryReservationMaintenanceJob().start();
}
