# Recibo final

Guarde a cópia preenchida fora de `.aihaus/artifacts/`. O instalador pode
substituir esse diretório inteiro. Consolide verificações, exceções e baixa
neste recibo, sem abrir uma cadeia de adendos ou recibos parciais.

- **Entrega:** tarefa/lote, ambiente, resultado, SHA verificado e versão.
- **Saúde e integridade:** resultado da checagem de saúde e digest aplicável,
  incluindo recuperação ou recuo quando executado.
- **Ressalvas:** `Backlog sugerido: [título curto | severidade/origem | arquivo/recurso | risco]`.
- **Evidências:** referências dos comandos, logs e resultados, decisão de
  autorização e gate independente quando aplicáveis. Omita segredos e PII.
- **Retirada e P0.2:** acessos temporários revogados, pendências com dono e prazo
  e limpeza técnica registrada pelo Tech Lead, que tem responsabilidade
  exclusiva pela baixa dos recursos P0.2.
- **Histórico:** referência ao registro append-only em
  `.aihaus/history/deliveries.jsonl`.
