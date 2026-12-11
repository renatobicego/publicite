import { ForbiddenException } from '@nestjs/common';
import { verifyToken } from '@clerk/express';

import { ClerkSignupGuard } from './clerk.signup.guard';

jest.mock('@clerk/express', () => ({ verifyToken: jest.fn() }));

const mockedVerify = verifyToken as jest.Mock;

function context(headers: Record<string, string>, body: any) {
  const request: any = { headers, body };
  return {
    request,
    ctx: { switchToHttp: () => ({ getRequest: () => request }) } as any,
  };
}

describe('ClerkSignupGuard', () => {
  const guard = new ClerkSignupGuard();

  beforeEach(() => mockedVerify.mockReset());

  it('deja pasar si el clerkId del body es el del token', async () => {
    mockedVerify.mockResolvedValue({ sub: 'user_1' });
    const { ctx, request } = context({ authorization: 'Bearer tok' }, { clerkId: 'user_1' });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request.clerkUserId).toBe('user_1');
  });

  it('rechaza el alta de otra cuenta', async () => {
    mockedVerify.mockResolvedValue({ sub: 'user_1' });
    const { ctx } = context({ authorization: 'Bearer tok' }, { clerkId: 'user_2' });
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rechaza sin token', async () => {
    const { ctx } = context({}, { clerkId: 'user_1' });
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
    expect(mockedVerify).not.toHaveBeenCalled();
  });

  it('rechaza un token inválido', async () => {
    mockedVerify.mockRejectedValue(new Error('invalid signature'));
    const { ctx } = context({ authorization: 'Bearer tok' }, { clerkId: 'user_1' });
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
