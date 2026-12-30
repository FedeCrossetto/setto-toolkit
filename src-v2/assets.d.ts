declare module '*.png' {
  const url: string
  export default url
}
declare module '*.sql?raw' {
  const text: string
  export default text
}
