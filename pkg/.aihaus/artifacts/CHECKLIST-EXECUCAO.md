# Checklist de execução

Guarde a cópia preenchida fora de `.aihaus/artifacts/`. O instalador pode
substituir esse diretório inteiro.

- **Escopo e responsáveis:** tarefa/lote, destino, SHA, recursos, janela,
  executor, responsável pela fila e autoridade aplicável.
- **Pacote de permissões e acessos:** resolução de todas as autorizações de
  início a fim, incluindo aplicar, verificar, recuar e retirar acessos ou
  recursos temporários. Registre escopo, titular, validade, referências de
  aprovação e contenção. Use referências, sem valores de credenciais ou PII.
- **Antes de aplicar:** snapshot disponível e verificado, isolamento e pausa
  planejada. Em produção, confirme staging verificado, recuo pronto, aval
  explícito da autoridade titular e o GO consolidado.
- **Execução e verificação:** sequência de comandos, mudanças esperadas,
  checagem de saúde e digest aplicável. Registre as referências de evidência.
- **Parada e recuo:** critério objetivo, quem pode parar, passos de recuo ou
  correção para frente conforme o plano, verificação após recuperação e
  responsável pela retirada de acessos e recursos.
- **Espera:** para cada dependência, registre quem responde e até quando.
