/** @type {import('next').NextConfig} */
export default {
  experimental: {
    // Upload de vários arquivos de texto no Acervo (a Vercel limita a ~4,5 MB por requisição).
    serverActions: { bodySizeLimit: "4mb" },
  },
};
