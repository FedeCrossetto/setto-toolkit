/** Por qué un nombre no sirve en Windows; null si está bien. */
export function badName(name: string): string | null {
  if (!name.trim()) return 'Escribí un nombre'
  if (/[\\/:*?"<>|]/.test(name)) return 'No puede tener \\ / : * ? " < > |'
  if ([...name].some((c) => c < ' ')) return 'Tiene caracteres que no se pueden usar'
  if (/[. ]$/.test(name)) return 'No puede terminar en punto ni en espacio'
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(name)) return 'Windows no permite ese nombre'
  return null
}

const KINDS: [string, string][] = [
  ['cs', 'cs csx'], ['code', 'vb vbs bas frm java kt go rs c cpp h hpp py rb php'], ['sql', 'sql'],
  ['xml', 'xml xsd xsl xslt config csproj vbproj props targets resx xaml nuspec'], ['html', 'html htm cshtml aspx ascx vue'],
  ['js', 'js jsx mjs cjs'], ['ts', 'ts tsx mts cts'], ['css', 'css scss less'], ['data', 'json jsonc yml yaml toml ini cfg conf env editorconfig gitignore gitattributes'],
  ['text', 'txt log md markdown rtf'], ['image', 'png jpg jpeg gif bmp ico svg webp'], ['shell', 'ps1 psm1 bat cmd sh'], ['zip', 'zip 7z rar gz nupkg'],
  ['pdf', 'pdf'], ['sheet', 'xls xlsx csv'], ['solution', 'sln slnx'],
]
const BY_EXT = new Map(KINDS.flatMap(([k, l]) => l.split(' ').map((e) => [e, k] as const)))
export const kindOf = (name: string): string => BY_EXT.get(name.split('.').pop()?.toLowerCase() ?? '') ?? 'other'
