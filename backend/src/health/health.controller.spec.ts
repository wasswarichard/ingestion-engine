import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('reports that the API process is up', () => {
    const controller = new HealthController();

    expect(controller.getHealth()).toEqual({
      status: 'ok',
      service: 'ingestion-engine',
    });
  });
});
