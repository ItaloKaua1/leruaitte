import { Link } from 'react-router'

export default function NotFoundPage() {
  return (
    <main className="pagina">
      <Link to="/" className="marca marca--link">
        <img src="/Icon-lero.svg" className="marca__simbolo" alt="" />
        <span className="marca__nome">Leruaitte</span>
      </Link>

      <h1 className="titulo">Essa conversa não existe.</h1>

      <p className="apoio">
        O link pode ter mudado de lugar, ou a página ainda não nasceu. Acontece.
      </p>

      <Link to="/" className="botao botao--primario">
        Voltar para o começo
      </Link>
    </main>
  )
}
