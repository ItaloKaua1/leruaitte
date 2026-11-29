import { Link } from 'react-router'

export default function CreateCommunityPage() {
  return (
    <main className="pagina">
      <Link to="/" className="marca marca--link">
        <img src="/Icon-lero.svg" className="marca__simbolo" alt="" />
        <span className="marca__nome">Leruaitte</span>
      </Link>

      <h1 className="titulo">Sua comunidade começa aqui.</h1>

      <p className="apoio">
        Um nome, dois canais pra começar, e pronto: é só chamar a galera.
      </p>

      <p className="aviso">
        Ainda estamos preparando o lugar. Vai dar pra criar a sua em breve.
      </p>

      <Link to="/" className="link">
        Voltar para o começo
      </Link>
    </main>
  )
}
