import {
  Link,
  Modal,
  ModalBody,
  ModalContent,
  ModalHeader,
  useDisclosure,
} from "@nextui-org/react";
import PrimaryButton from "../PrimaryButton";
import { cloneElement, isValidElement } from "react";

// Define a type for elements that can have onClick/onPress handlers
type ButtonLikeElement = React.ReactElement<{
  onClick?: (e: React.MouseEvent) => void;
  onPress?: (e: any) => void;
}>;

const GlosaryModal = ({ customButton }: { customButton?: React.ReactNode }) => {
  const { isOpen, onOpen, onOpenChange } = useDisclosure();
  const renderButton = () => {
    if (customButton && isValidElement(customButton)) {
      // Type assertion to tell TypeScript this element has onClick/onPress props
      const buttonElement = customButton as ButtonLikeElement;

      return cloneElement(buttonElement, {
        onClick: () => onOpen(),
      });
    }

    // Default button
    return (
      <PrimaryButton
        onPress={onOpen}
        variant="light"
        className="hover:text-primary text-left"
      >
        Glosario
      </PrimaryButton>
    );
  };

  return (
    <>
      {renderButton()}
      <Modal
        size="xl"
        placement="center"
        scrollBehavior="inside"
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        classNames={{
          wrapper: "z-[100000000]",
          backdrop: "z-[100000000]",
        }}
      >
        <ModalContent>
          <ModalHeader>Glosario funcional de Publicite</ModalHeader>
          <ModalBody>
            <p>
              Aquí podrás encontrar algunos conceptos y términos que usaremos en
              el sitio para que te acompañen y descubras funcionalidades
              mientras lo navegas. Para empezar, debes tener en cuenta una
              cuestión principal del funcionamiento del sitio. <br /> Puedes
              usarlo de dos maneras:
            </p>

            <ul className="list-disc list-inside">
              <li>
                Utiliza el sitio como usuario invitado. (Usuario Guest o
                Invitado.)
              </li>
              <li>
                Utiliza el sitio como usuario registrado. (Usuarios
                registrados.)
              </li>
            </ul>

            <p>
              La utilización del sitio como usuario registrado, te permitirá
              publicar y tendrás accesibilidad a funciones totales. Al adquirir
              planes y ampliaciones obtendrás un uso aún más extenso para
              publicar. <br />
              <strong>Registrarse:</strong> <br />
              Regístrate como empresa o persona. Si te registras como
              persona, verificamos tu DNI con los registros oficiales junto
              con tu nombre, apellido y fecha de nacimiento: cárgalos como
              figuran en tu documento, porque si no coinciden no se completa
              el registro. Un mismo DNI sólo puede tener una cuenta
              verificada. <br />
              <strong> Inicio de sesión:</strong> <br />
              Inicia sesión una vez registrado.
            </p>

            <p>
              <strong> Cartel de usuario:</strong>
            </p>
            <ul className="list-disc list-inside">
              <li>
                Configura la visibilidad de la información personal de tu
                Cartel.
              </li>
              <li>Configura tu cuenta.</li>
              <li>
                Desde tu cartel de usuario podrás acceder a un abanico de
                funcionalidades.
              </li>
            </ul>

            <p>
              <strong>Publicar:</strong>
            </p>
            <ul className="list-disc list-inside">
              <li>
                Anuncios: Puedes publicar anuncios de oferta (bienes y
                servicios) o de necesidad.
              </li>
              <li>
                Anuncios geolocalizados: están determinados por una localización
                y rango de alcance. ¡Todos aquellos usuarios que coincidan con
                estos factores podrán ver tus anuncios, configúralos! Se ven en
                Anuncios digitales en Soon › Geolocalizados.
              </li>
              <li>
                Anuncios de agenda: están relacionados únicamente a tu agenda de
                contactos. ¡Quiere decir que este tipo de anuncio será
                únicamente para tus contactos, configúralos! Se ven en Anuncios
                digitales en Soon › Agenda de contactos.
              </li>
              <li>
                Dónde se ve un anuncio geolocalizado (o un blog): al elegir la
                ubicación, elegís Mundo, Continente, País, Provincia, Ciudad,
                Barrio o un Radio en km. Con una zona lo ve sólo quien esté en
                esa misma zona, sin pasar el límite (un anuncio sólo para CABA
                no llega a Montevideo); con el radio, cualquiera dentro del
                círculo.
              </li>
              <li>
                Espacios publicitarios: radios, streaming, TV, vía pública,
                diarios, revistas e influencers publican su espacio para que
                las marcas los contacten. Están en Anuncios › Espacios
                publicitarios, con una solapa por medio. Sólo los publican las
                cuentas Empresa / Agente (se elige al registrarse) y son
                siempre geolocalizados. Soonpublicité genera el contacto, no
                realiza ventas.
              </li>
              <li>
                Revistas: Podrás crear revistas, propias o compartidas, y desde
                las mismas, secciones. ¡Envía todo tipo de anuncios para crear
                tus revistas y secciones!
              </li>
              <li>
                Grupos: Podrás crear grupos y asignar colaboradores. ¡Invita o
                permite miembros nuevos! ¡Se parte de nuevos grupos!
              </li>
            </ul>

            <p>
              <strong>Ten en cuenta que:</strong> <br />
              Al momento de publicar, podrás configurar quienes de tus contactos
              de agenda podrán visualizar los anuncios. Hay tres tipos de
              relaciones. Contacto – Amigo – TopAmigo. Es necesario la
              activación a tu cuenta por parte de otros usuarios para que dichos
              anuncios sean vistos. Es decir, además de ser tu contacto en
              agenda, ha de activar tu contacto, para que así, tu anuncio sea
              visto.
            </p>
            <ul className="list-disc list-inside">
              <li>
                Si configuras para Contacto, tanto tus relaciones de Contacto,
                tus Amigos y TopAmigos verán tu anuncio;
              </li>
              <li>
                Si configuras para Amigo, tus relaciones de Contacto ya no verán
                dicho anuncio, pero si tus Amigos y TopAmigos,
              </li>
              <li>
                y finalmente si configuras para TopAmigos, solo este tipo de
                relación vera el anuncio determinado.
              </li>
            </ul>
            <p>
              Para los anuncios geolocalizados, dependerá el rango de alcance y
              localización del anuncio. Esto determina quienes verán tus
              anuncios geolocalizados. Recuerda que puedes configurar dicha
              localización. Además, al buscar, se otorga el poder de alterar la
              ubicación a voluntad.
            </p>

            <p>
              <strong>Agenda de contactos:</strong>
            </p>
            <ul className="list-disc list-inside">
              <li>
                Busca, encuentra y crea relaciones mutuas con otros contactos.
              </li>
              <li>
                Puedes sumar cuantas relaciones quieras a tu agenda de
                contactos.
              </li>
              <li>
                Activa los contactos de tu agenda para poder visualizar sus
                anuncios.
              </li>
            </ul>

            <p>
              <strong>Pizarra:</strong> <br />
              Escribe un mensaje! Según la configuración de visibilidad que
              determines, dichos usuarios podrán ver tu pizarra.
            </p>

            <p>
              <strong>Explorar:</strong> <br />
              ¡En esta sección es donde sucede la acción! Los anuncios están en
              la solapa <strong>Anuncios digitales en Soon</strong>, que tiene
              tres solapas:
            </p>
            <ul className="list-disc list-inside">
              <li>Todos: todo lo que puedes ver</li>
              <li>
                Geolocalizados: los anuncios públicos cerca tuyo, del más
                cercano al más lejano
              </li>
              <li>
                Agenda de contactos: los anuncios de tus contactos (top amigos,
                amigos y contactos)
              </li>
            </ul>

            <p>
              En la solapa Geolocalizados encontrarás todos los anuncios
              geolocalizados que los usuarios publiquen según localización. Puedes
              configurar la ubicación de manera sencilla. Es decir, el alcance y
              localización del anuncio puede variar, pero puedes ajustar la
              ubicación. Si esto coincide o se integran entonces lo
              visualizaras. En la solapa Agenda de contactos encontraras los
              anuncios de tus contactos de agenda. Esto significa que, según
              como tu usuario-contacto, con relación establecida, configure la
              visibilidad del anuncio, lo encontraras en esta solapa. Ya sabes,
              debes activar los contactos que quieras visualizar. Además, tienes
              las solapas de Pizarra, Carteles de Usuario y Grupos, en las
              cuales, hay: pizarras configuradas según visibilidad permitida,
              perfiles de todos los usuarios y grupos creados por los usuarios.
            </p>

            <p>
              <strong>Actividad del anuncio:</strong> <br />
              Los anuncios activos serán visibles en solapas según qué tipo de
              anuncio sea, por localización o por tu agenda de contactos. Un
              anuncio inactivo es un anuncio que ya no se está mostrando, es de
              resolver este anuncio como uno a volver a activar, quitarlo de la
              visibilidad para todos manteniéndolo en reserva, o simplemente
              puedes eliminarlo. Los anuncios vencidos son anuncios obsoletos,
              ya cumplieron con una fecha determinada.{" "}
              <em>*No queremos que pierdas tus anuncios!</em> Si tienes
              inconvenientes con los pagos los encontraras como inactivos.
            </p>

            <p>
              <strong>Mis Producciones (blogs):</strong> <br />
              Publica tu contenido propio en un blog, personal o de un grupo:
              fotos, videos, audios, escritos, documentos y artículos.
            </p>
            <ul className="list-disc list-inside">
              <li>
                Blog geolocalizado o de mi agenda: como un anuncio, un blog
                personal es geolocalizado (público o para registrados, visible para quien esté
                dentro del radio de su ubicación) o de agenda (visible sólo
                para tus contactos, amigos o top amigos). Tu plan tiene un
                cupo de cada tipo. Se cambia desde Editar blog → Editar
                Comportamiento.
              </li>
              <li>
                Explorar: en Producciones están las solapas Producciones
                (todo lo que puedes ver), Producciones geolocalizadas (cerca
                tuyo) y Producciones de mi agenda (por contactos, amigos o top
                amigos), con buscador. En geolocalizadas y de mi agenda puedes
                filtrar por cómo se entra
                al blog: gratuitos (sin ticket), ticket gratis o ticket
                pago.
              </li>
              <li>
                Súper botón Crear (+ Crear, abajo a la derecha): primero
                &quot;Crear nuevo blog&quot;; dentro de tu blog, crear ahí
                mismo una carpeta, un artículo, un álbum de fotos, una
                película, serie o disco, o subir archivos.
              </li>
              <li>
                Colecciones: una carpeta puede ser un Álbum (fotos y videos del
                mismo tamaño), una Película (video grande con afiche y
                sinopsis), una Serie de videos (capítulos en orden) o un Disco
                (tapa y lista de temas). Se elige al crearla o con
                &quot;Configurar&quot; dentro de la carpeta.
              </li>
              <li>
                Love It 💖: en un álbum con Love It activado pasas las fotos una
                por una a pantalla completa y votas cada una llevándola hacia
                una hora del reloj: arriba (12 h) Fan, derecha (15 h) Me gusta,
                abajo (18 h) Más o menos e izquierda (21 h) No. En el celular
                deslizas la foto; en la compu también puedes usar las flechas.
                Puedes cambiar tu voto cuando quieras. El dueño del blog ve qué
                votó cada persona en &quot;Resultados Love It&quot;.
              </li>
              <li>
                Archivos grandes: un video puede pesar hasta 8 GB (fotos 64 MB,
                audios 512 MB, PDF y documentos 256 MB). Lo que limita es el
                almacenamiento de tu plan más los packs.
              </li>
              <li>
                Almacenamiento: el espacio de tu plan es uno solo y suma los
                archivos de tus blogs y las fotos y videos de tus anuncios. Lo
                ves en Control de Consumo.
              </li>
              <li>
                Fechas de vigencia: el blog se ve sólo entre la fecha de inicio
                (obligatoria) y la de cierre (opcional). Fuera de ese rango no
                aparece en Explorar y quien entra por link ve un aviso; no se
                borra nada.
              </li>
              <li>
                Estantería: debajo del encabezado del blog, un estante con tus
                recomendaciones (libros, películas, podcasts, música, links,
                imágenes…). Tócalas para ver su ficha.
              </li>
              <li>
                Videos de YouTube: en un artículo, el bloque YouTube embebe el
                video con sólo pegar su link.
              </li>
              <li>
                Organiza: crea carpetas y subcarpetas, sube varios archivos a la
                vez o arrástralos desde tu computadora y suéltalos sobre el blog
                o sobre una carpeta.
              </li>
              <li>
                Mueve: selecciona uno o varios elementos y toca
                &quot;Mover&quot; para elegir la carpeta de destino, o arrastra
                el elemento y suéltalo sobre una carpeta.
              </li>
              <li>
                Navega: usa las flechas Atrás y Adelante, busca por nombre,
                filtra por tipo, ordena y elige entre cuadrícula ordenada (todos
                los recuadros iguales), cuadrícula libre o lista. En la grilla puedes agrandar o achicar los íconos.
                Dentro de un archivo, pasa al anterior o al siguiente.
              </li>
              <li>
                Ver como visitante: revisa cómo queda tu blog o tu artículo sin
                los controles de edición.
              </li>
              <li>
                Compartir: cada carpeta, archivo o artículo tiene su propio
                link, que lleva directo a ese contenido y no al inicio del
                blog.
              </li>
              <li>
                Alcance, clave y tickets: define quién ve cada contenido, pide
                una clave de acceso o elige cómo se entra a cada cosa: libre
                (sin ticket), con ticket gratuito (el visitante lo saca con un
                clic y vos sabés cuánta gente entra) o con ticket pago.
              </li>
              <li>
                Cuentas de cobro: en Administrar cuenta › Suscripción guardás
                uno o varios alias o CBU/CVU. Al configurar un ticket pago los
                elegís con un toque, sin volver a escribirlos.
              </li>
              <li>
                Sólo yo: deja el blog, una carpeta, un archivo o un artículo
                visible únicamente para ti, aunque otro tenga la clave o el
                link.
              </li>
              <li>
                Mapa de tickets (menú Opciones): todo el blog en recuadros de
                colores. Verde es gratis, azul es ticket gratuito y naranja es
                ticket pago. Toca un recuadro para configurar su ticket.
              </li>
              <li>
                Fans: el contador está junto al título del blog. Toca
                &quot;Hacerme fan&quot; para seguirlo.
              </li>
              <li>
                Artículos: al escribir se muestra el recuento de palabras y
                tienes una barra de formato fija arriba del editor, como en
                Word.
              </li>
              <li>
                PDF y Word (.docx): se leen dentro del blog, sin descargarlos.
              </li>
              <li>
                Tablero de trabajo: envía a tu blog las imágenes generadas y
                las Valuaciones IA. Como al guardar un anuncio en una revista,
                elegís el blog y, dentro, el inicio, una carpeta o una carpeta
                nueva.
              </li>
              <li>
                Tus imágenes (Tablero de trabajo): en el chat libre, subí hasta
                12 fotos en el panel izquierdo, editalas y tocá hasta 4 para
                usarlas de referencia: Cubito genera la imagen nueva a partir
                de ellas. Con &quot;Seguir trabajándola&quot; pasás una imagen
                generada al panel. Las fotos quedan en tu navegador hasta que
                las envíes a un blog.
              </li>
              <li>
                Memoria del Tablero de trabajo: al volver, retomás tu última
                conversación con Cubito. Con &quot;Historial&quot; ves y retomás
                las anteriores, y con &quot;Nueva&quot; empezás otra. Enter
                envía y Shift+Enter agrega un renglón. Las imágenes generadas
                no se guardan en la conversación: descargalas o envialas a tu
                blog.
              </li>
              <li>
                Denuncias: se hacen desde el menú de opciones del blog. Tu
                identidad queda protegida: el dueño ve qué se denunció y el
                motivo, pero no quién lo hizo.
              </li>
              <li>
                Reseñas y comentarios: el puntaje del blog y el botón para
                reseñar están en su encabezado. En los comentarios, toca la foto
                o el @usuario para ir a su cartel; quien escribió un comentario
                puede eliminarlo.
              </li>
              <li>
                Eliminar blog: para confirmar hay que escribir el nombre del
                blog. Se borra todo su contenido.
              </li>
            </ul>

            <p>
              <strong>Planes y ampliaciones.</strong> <br />
              Tienes planes para elegir y desde estos puedes crear ampliaciones
              dentro del plan. Conócelos y elige el tuyo!
            </p>
            <ul className="list-disc pl-5 flex flex-col gap-1">
              <li>
                Packs: se suman a tu plan (también al Gratis) y se renuevan cada
                mes. Hay packs de publicaciones y, cuando estén a la venta, de
                tokens de IA y de almacenamiento. Puedes tener uno de cada uno.
              </li>
              <li>
                Cambiar de plan: conservas los límites de tu plan anterior hasta
                su próxima fecha de cobro, por el tiempo que ya pagaste. Si
                después te sobran anuncios, quedan activos, pero no puedes crear
                nuevos hasta estar por debajo del límite.
              </li>
              <li>
                Hacete Amigo: armá tu grupo y pagá menos. Uno paga por todos con
                débito automático y el descuento es para siempre (2 → 15 %, 3 →
                20 %, 4 → 25 %, 5 o más → 30 %). Para pagar, cada uno tiene que
                haber publicado un anuncio o una producción, y es para quien no
                tiene un plan pago. Una vez pagado el grupo queda fijo: si alguien
                se baja, se cancela el plan para todos.
              </li>
              <li>
                Regalar un plan: regalá 1, 2, 3 o 5 meses de un plan con un solo
                pago, a alguien con cuenta o a un email. Los meses cuentan desde
                que la persona lo activa. No se le puede regalar a quien ya tiene
                un plan pago.
              </li>
            </ul>

            <p>
              ¡Eso es todo! ¡Así de sencillo! Si tienes preguntas del
              funcionamiento del sitio, sugerencias o cualquier consulta, no
              dudes en comunicarte a:{" "}
              <Link href="mailto:publicite@soonpublicite.com">
                publicite@soonpublicite.com
              </Link>{" "}
              <br /> <strong>¡Muchas gracias! ¡Bienvenido a Publicite!</strong>
            </p>
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
};

export default GlosaryModal;
