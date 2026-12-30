/**
 * tedious carga los paquetes de Azure aunque no se usen (suman 44 MB). Setto entra con usuario y
 * contraseña de SQL Server, así que se reemplazan por esto (alias en electron.vite.config.ts).
 */
class Unavailable { constructor() { throw new Error('El ingreso con Azure no está disponible en Setto') } }
export const isTokenCredential = (): boolean => false
export { Unavailable as ClientSecretCredential, Unavailable as CryptographyClient, Unavailable as DefaultAzureCredential, Unavailable as KeyClient, Unavailable as ManagedIdentityCredential, Unavailable as UsernamePasswordCredential }
