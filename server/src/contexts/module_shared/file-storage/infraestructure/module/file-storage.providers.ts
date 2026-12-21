import { Provider } from '@nestjs/common';

import {
  FILE_STORAGE_GATEWAY,
  FILE_STORAGE_SERVICE,
} from '../../domain/file-storage.interface';
import { FileStorageService } from '../../application/file-storage.service';
import { FirebaseStorageGateway } from '../firebase-storage.gateway';

/**
 * Servicio de archivos para los módulos que lo usan por dentro (Producciones).
 * Igual que `USER_STORAGE_USAGE_SERVICE`, se registra en cada módulo que lo
 * necesita para no sumar dependencias entre módulos; en los tests se pisa
 * `FILE_STORAGE_GATEWAY` con un mock.
 */
export const FILE_STORAGE_PROVIDERS: Provider[] = [
  { provide: FILE_STORAGE_GATEWAY, useClass: FirebaseStorageGateway },
  { provide: FILE_STORAGE_SERVICE, useClass: FileStorageService },
];
