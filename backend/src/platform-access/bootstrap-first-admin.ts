import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { PlatformAccessService } from './platform-access.service.js';

const [rawEmail, rawFirstName, rawLastName] = process.argv.slice(2);
if (!rawEmail || !rawFirstName || !rawLastName) {
  console.error('Usage: npm run platform-admin:bootstrap -- <email> <first-name> <last-name>');
  process.exitCode = 2;
} else {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const access = app.get(PlatformAccessService);
    const invitation = await access.bootstrapFirstAdmin(rawEmail, rawFirstName, rawLastName);
    console.log(`First platform admin invitation queued for ${invitation.email}. It expires in ${invitation.expiresInHours} hours.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Could not create the first platform admin invitation.');
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}
