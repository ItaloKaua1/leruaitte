import { Link } from 'react-router'

export default function HomePage() {
  return (
    <main className="boas-vindas">
      <div className="marca">
        <img src="/Icon-lero.svg" className="marca__simbolo" alt="" />
        <span className="marca__nome">Leruaitte</span>
      </div>

      <h1 className="titulo">
        Chega junto.
        <br />O papo é nosso.
      </h1>

      <p className="apoio">
        Uma ideia, um projeto ou só um “oi”. Pode chegar do seu jeito.
      </p>

      <div className="acoes">
        <Link to="/entrar" className="botao botao--primario">
          Chega junto
        </Link>
        <Link to="/criar-comunidade" className="botao botao--secundario">
          Criar comunidade
        </Link>
      </div>

      <p className="rodape">
        <span className="presenca presenca--disponivel" aria-hidden="true" />
        Tem lugar pra mais um.
      </p>
    </main>
  )
}
