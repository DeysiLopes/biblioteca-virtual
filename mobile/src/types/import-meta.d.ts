// O core compartilhado (src/core) usa import.meta.env (Vite) — o mobile
// typecheca os mesmos arquivos, então declaramos o formato aqui.
// Em runtime o Metro não define env; os caminhos que leem VITE_* só são
// executados no scan por link, que ainda não existe no mobile.
interface ImportMeta {
  env: Record<string, string | undefined>;
}
