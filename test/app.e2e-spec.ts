import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';

describe('Kourier (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.KOLECTO_DIR = '/nonexistent';
    delete process.env.JIRA_EMAIL;
    delete process.env.JIRA_API_TOKEN;
    const { AppModule } = await import('../src/app.module.js');
    app = await NestFactory.create(AppModule, { logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const postJson = (path: string, body: string) =>
    request(app.getHttpServer()).post(path).set('content-type', 'application/json').send(body);

  it('serves the page at /', async () => {
    const res = await request(app.getHttpServer()).get('/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.text).toMatch(/<html/i);
  });

  it('answers an unknown API route with a JSON 404, not the page', async () => {
    const res = await request(app.getHttpServer()).get('/api/x');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.body.message).toBe('Cannot GET /api/x');
  });

  it('answers that Jira is not configured without JIRA_EMAIL / JIRA_API_TOKEN', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/jira/tickets?base=release/purchase/1.0.0&head=release/purchase/1.0.1',
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ configured: false });
  });

  it('refuses the Jira update when Jira is not configured', async () => {
    const res = await postJson(
      '/api/jira/release',
      JSON.stringify({ base: 'release/purchase/1.0.0', head: 'release/purchase/1.0.1' }),
    );
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Jira non configuré : ajoutez JIRA_EMAIL et JIRA_API_TOKEN');
  });

  it('answers 400 to an invalid branch in the query', async () => {
    const res = await request(app.getHttpServer()).get('/api/pending?base=main');
    expect(res.status).toBe(400);
    expect(res.body.message).toEqual(['Branche de release invalide']);
  });

  it("answers 400 with the schema's message to an invalid body", async () => {
    const res = await postJson(
      '/api/releases',
      JSON.stringify({ base: 'release/purchase/1.0.0', bump: 'patch', shas: [] }),
    );
    expect(res.status).toBe(400);
    expect(res.body.message).toEqual(['Sélectionnez au moins un commit']);
  });

  it('answers 400 with the reason to a prod deploy without the retyped version', async () => {
    const res = await postJson('/api/deploy', JSON.stringify({ branch: 'release/purchase/1.0.0', env: 'prod' }));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      statusCode: 400,
      message: 'Confirmation requise : retapez la version 1.0.0',
      error: 'Bad Request',
    });
  });

  it('answers 400 to a malformed JSON body', async () => {
    const res = await postJson('/api/releases', '{oops');
    expect(res.status).toBe(400);
    expect(res.body.message).toBeTruthy();
  });

  it("answers 500 to a git failure and keeps git's message", async () => {
    const res = await request(app.getHttpServer()).get('/api/pending?base=release/purchase/1.0.0');
    expect(res.status).toBe(500);
    expect(res.body.message).toMatch(/nonexistent/);
  });

  it('refuses an API call from another site (403)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/deploy')
      .set('sec-fetch-site', 'cross-site')
      .type('form')
      .send({ branch: 'release/purchase/1.0.0', env: 'prod', confirm: '1.0.0' });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      statusCode: 403,
      message: "Requête refusée : seule la page de Kourier peut appeler l'API",
      error: 'Forbidden',
    });
  });

  it('refuses an API call addressed to another host name (403)', async () => {
    const res = await request(app.getHttpServer()).get('/api/state').set('host', 'attacker.example:4321');
    expect(res.status).toBe(403);
  });

  it("answers 500 with Nest's body to a git failure", async () => {
    const res = await request(app.getHttpServer()).get('/api/state');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      statusCode: 500,
      message: expect.stringMatching(/nonexistent/),
      error: 'Internal Server Error',
    });
  });
});
