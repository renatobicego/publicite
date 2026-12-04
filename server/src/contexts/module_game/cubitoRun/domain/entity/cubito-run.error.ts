import { HttpException, HttpStatus } from '@nestjs/common';

/*
Error que el juego le muestra al jugador. El juego lee `message` de la respuesta
(como hacía con los errores de Supabase), así que la respuesta tiene que ser un
texto y no el objeto que arman BadRequestException y compañía: el
AllExceptionsFilter devuelve `getResponse()` tal cual como `message`.
*/
export class CubitoRunError extends HttpException {
  constructor(message: string, status: HttpStatus = HttpStatus.BAD_REQUEST) {
    super(message, status);
  }
}
