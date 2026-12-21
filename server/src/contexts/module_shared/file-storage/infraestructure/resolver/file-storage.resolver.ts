import { ForbiddenException, Inject, UseGuards } from '@nestjs/common';
import { Args, Context, Mutation, Resolver } from '@nestjs/graphql';

import { ClerkAuthGuard } from 'src/contexts/module_shared/auth/clerk-auth/clerk.auth.guard';
import { CustomContextRequestInterface } from 'src/contexts/module_shared/auth/custom_request/custom.context.request.interface';
import { FILE_STORAGE_ADAPTER } from '../../domain/file-storage.interface';
import {
  FileStorageAdapterInterface,
  FileStorageRequestContext,
} from '../../domain/file-storage.adapter.interface';
import {
  CreateUploadSessionInput,
  UploadedFile,
  UploadSession,
} from '../../domain/models_graphql/file-storage.graphql';

type GqlContext = { req: CustomContextRequestInterface };

/**
 * Subidas a Firebase Storage. El usuario sale siempre del token
 * (`userRequestId`), nunca del input.
 */
@Resolver()
export class FileStorageResolver {
  constructor(
    @Inject(FILE_STORAGE_ADAPTER)
    private readonly fileStorageAdapter: FileStorageAdapterInterface,
  ) {}

  private requestContext(
    context: GqlContext,
    origin?: string | null,
  ): FileStorageRequestContext {
    const req = context.req;
    // El token de "no registrado" pasa ClerkAuthGuard sin usuario.
    if (!req?.isUserRegister || !req.userRequestId) {
      throw new ForbiddenException('Unauthorized');
    }
    const header = (name: string) => {
      const value = req.headers?.[name];
      return (Array.isArray(value) ? value[0] : value) ?? null;
    };
    return {
      userId: req.userRequestId,
      token: header('authorization'),
      // Las server actions de Next llaman desde el server: el origen del
      // navegador viaja como argumento. Si no, se usa el header del request.
      origin: origin ?? header('origin'),
    };
  }

  @Mutation(() => UploadSession, {
    description: 'Abre una sesión de subida reanudable a Firebase Storage.',
  })
  @UseGuards(ClerkAuthGuard)
  async createUploadSession(
    @Args('input', { type: () => CreateUploadSessionInput })
    input: CreateUploadSessionInput,
    @Args('origin', { type: () => String, nullable: true })
    origin: string | null,
    @Context() context: GqlContext,
  ): Promise<UploadSession> {
    const [session] = await this.fileStorageAdapter.createUploadSessions(
      [input],
      this.requestContext(context, origin),
    );
    return session;
  }

  @Mutation(() => [UploadSession], {
    description: 'Abre varias sesiones de subida a la vez (hasta 20).',
  })
  @UseGuards(ClerkAuthGuard)
  async createUploadSessions(
    @Args('inputs', { type: () => [CreateUploadSessionInput] })
    inputs: CreateUploadSessionInput[],
    @Args('origin', { type: () => String, nullable: true })
    origin: string | null,
    @Context() context: GqlContext,
  ): Promise<UploadSession[]> {
    return this.fileStorageAdapter.createUploadSessions(
      inputs,
      this.requestContext(context, origin),
    );
  }

  @Mutation(() => UploadedFile, {
    description:
      'Confirma una subida: lee el peso real y borra el archivo si supera el tope.',
  })
  @UseGuards(ClerkAuthGuard)
  async confirmUpload(
    @Args('key', { type: () => String }) key: string,
    @Context() context: GqlContext,
  ): Promise<UploadedFile> {
    const [file] = await this.fileStorageAdapter.confirmUploads(
      [key],
      this.requestContext(context),
    );
    return file;
  }

  @Mutation(() => [UploadedFile], { description: 'Confirma varias subidas.' })
  @UseGuards(ClerkAuthGuard)
  async confirmUploads(
    @Args('keys', { type: () => [String] }) keys: string[],
    @Context() context: GqlContext,
  ): Promise<UploadedFile[]> {
    return this.fileStorageAdapter.confirmUploads(
      keys,
      this.requestContext(context),
    );
  }

  @Mutation(() => Boolean, {
    description:
      'Borra archivos de Firebase Storage subidos por el usuario (o cualquiera, si es admin). Ignora las keys de UploadThing y las ajenas.',
  })
  @UseGuards(ClerkAuthGuard)
  async deleteStoredFiles(
    @Args('keys', { type: () => [String] }) keys: string[],
    @Context() context: GqlContext,
  ): Promise<boolean> {
    return this.fileStorageAdapter.deleteStoredFiles(
      keys,
      this.requestContext(context),
    );
  }
}
