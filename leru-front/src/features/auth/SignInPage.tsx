import { Link } from 'react-router'

export default function SignInPage() {
  return (
    <main className="pagina">
      <Link to="/" className="marca marca--link">
        <img src="/Icon-lero.svg" className="marca__simbolo" alt="" />
        <span className="marca__nome">Leruaitte</span>
      </Link>

      <h1 className="titulo">Que bom te ver!</h1>

      <p className="apoio">
        Daqui a pouco é só entrar e continuar de onde parou.
      </p>

      <p className="aviso">
        A entrada ainda está sendo preparada. Nada de pressa — quando estiver
        pronta, o seu lugar continua aqui.
      </p>

      <Link to="/" className="link">
        Voltar para o começo
      </Link>
    </main>
  )
}
