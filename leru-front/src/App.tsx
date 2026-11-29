import './App.css'

function App() {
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
        <button type="button" className="botao botao--primario">
          Chega junto
        </button>
        <button type="button" className="botao botao--secundario">
          Criar comunidade
        </button>
      </div>

      <p className="rodape">
        <span className="presenca presenca--disponivel" aria-hidden="true" />
        Tem lugar pra mais um.
      </p>
    </main>
  )
}

export default App
