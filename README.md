# painel-fpa-app (público)

Tela do **Painel Gerencial FP&A** da Vulp Air, publicada pelo GitHub Pages.

Este repositório não tem dados, senha nem chave secreta. Os dados ficam no Supabase e só são entregues depois do login
(convite + código por e-mail + autenticador), filtrados no banco pelo grupo de acesso de cada pessoa.

| Arquivo | O que tem |
|---|---|
| `index.html` | O painel (abas, gráficos, exportações) |
| `vfpa.js` | Login, ligação com o Supabase e tela de carga (`#carga`, só administrador) |
| `config.js` | Endereço do Supabase e chave publishable (pública por natureza) |
| `supabase.js` | Biblioteca oficial do Supabase (supabase-js 2.120.1) |

O banco, as regras de acesso e o guia de implantação ficam no repositório privado `painel-fpa`.
