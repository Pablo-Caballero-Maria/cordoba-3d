# Política de seguridad

## Versiones con soporte

| Versión                   | Soporte |
| ------------------------- | :-----: |
| 1.0.x (la última, `main`) |   ✅    |
| < 1.0.0                   |   ❌    |

Solo la última versión de `main` recibe correcciones.

## Cómo informar de una vulnerabilidad

> [!IMPORTANT]
> **No abras un _issue_ público** para un problema de seguridad.

Infórmame en privado a través de GitHub: **[Report a vulnerability](https://github.com/Pablo-Caballero-Maria/cordoba-3d/security/advisories/new)** (pestaña _Security_ →
_Advisories_ → _Report a vulnerability_). Incluye:

1. qué está afectado (fichero, ruta de la API, función…) y la versión o el _commit_;
2. cómo reproducirlo, paso a paso;
3. el impacto que esperas (qué podría leer, cambiar o romper alguien);
4. una corrección o mitigación, si se te ocurre.

Confirmaré que lo he recibido en un plazo de **7 días**, te mantendré al tanto mientras lo corrijo y te
mencionaré en el aviso y en el [registro de cambios](CHANGELOG.md), salvo que prefieras el anonimato.

## Alcance

- La API de cuentas y partidas (`src/app/api/`, `src/server/`): autenticación, sesiones, bloqueo tras
  intentos fallidos, defensa CSRF y acceso a MongoDB.
- Cualquier forma de leer o modificar la partida de otra cuenta.
- Secretos expuestos en el repositorio o en el cliente (la cadena de conexión de MongoDB solo
  debe vivir en las variables de entorno de Vercel y en `.env.local`).

Fuera de alcance: los errores del mapa (usa la plantilla «Error en el mapa»).

## Qué hace ya el repositorio

- **Cabeceras de seguridad** en todas las respuestas (`src/lib/security-headers.ts`): CSP sin orígenes de
  código ajenos, HSTS, `nosniff`, sin marcos y sin permisos del navegador que no se usan.
- **Contraseñas** con _hash_ (Better Auth), sesión en una _cookie_ `HttpOnly`, límite de peticiones por IP y
  bloqueo de la cuenta tras 10 contraseñas incorrectas.
- **Dependabot**: actualizaciones semanales de npm, uv y GitHub Actions.
- **CodeQL**: análisis del código y de los _workflows_ en cada _push_, _pull request_ y cada semana.
