import { ForbiddenException, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost']);

/**
 * Only Kourier's own page may call the API. Listening on 127.0.0.1 is not enough: any site open in the browser
 * can post a form to it (the browser marks it `Sec-Fetch-Site: cross-site`), or reach it under its own domain name
 * resolved to 127.0.0.1 (DNS rebinding: the Host is that name). curl sends neither, and stays allowed.
 */
@Injectable()
export class SameOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const site = request.headers['sec-fetch-site'];
    if (!ALLOWED_HOSTS.has(request.hostname) || site === 'cross-site' || site === 'same-site') {
      throw new ForbiddenException("Requête refusée : seule la page de Kourier peut appeler l'API");
    }
    return true;
  }
}
