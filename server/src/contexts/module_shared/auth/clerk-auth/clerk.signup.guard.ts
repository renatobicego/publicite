import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { verifyToken } from '@clerk/express';

/**
 * Para el alta de una cuenta (`POST /user/personal` y `/user/business`), que
 * todavía no tiene `mongoId`: valida el token de Clerk y exige que el `clerkId`
 * del body sea el del token. Así nadie da de alta cuentas ajenas ni usa el
 * registro para consultar el DNI de otra persona.
 *
 * El `ClerkAuthGuard` no sirve acá porque lee el `mongoId` del token.
 */
// Lo muestra el onboarding tal cual.
const SESSION_MESSAGE =
  'No pudimos validar tu sesión. Volvé a iniciar sesión e intentá de nuevo.';

@Injectable()
export class ClerkSignupGuard implements CanActivate {
  private readonly logger = new Logger(ClerkSignupGuard.name);

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const header = String(request.headers?.['authorization'] ?? '');
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      this.logger.warn('Alta sin token de Clerk');
      throw new ForbiddenException(SESSION_MESSAGE);
    }

    let clerkUserId: string | undefined;
    try {
      const payload = await verifyToken(token, {
        secretKey: process.env.CLERK_SECRET_KEY,
      });
      clerkUserId = payload?.sub;
    } catch (error: any) {
      this.logger.warn(`Alta con token de Clerk inválido: ${error?.message ?? error}`);
      throw new ForbiddenException(SESSION_MESSAGE);
    }

    const bodyClerkId = request.body?.clerkId;
    if (!clerkUserId || bodyClerkId !== clerkUserId) {
      this.logger.warn('Alta con un clerkId que no es el del token');
      throw new ForbiddenException(SESSION_MESSAGE);
    }

    request.clerkUserId = clerkUserId;
    return true;
  }
}
