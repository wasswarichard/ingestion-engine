import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module.js';

// One module per concern. Imports, books, decisions and reports are added
// by their increments (plan.md section 4).
@Module({
  imports: [HealthModule],
})
export class AppModule {}
