---
name: reverse-engineering
description: Analisa binários com o servidor MCP `rea` (Ghidra headless). Use quando o usuário pedir engenharia reversa, descompilação, pseudocódigo de função, xrefs/referências, listar procedimentos ou strings, buscar padrões de bytes, comparar funções ou mapear um binário (.exe, .dll, .so, .dylib, firmware, apk nativo). Modo estático e somente leitura.
---
# Engenharia Reversa (REA + Ghidra)

Trabalha sobre o binário **em disco**, sem executá-lo. O REA fala com o Ghidra via `analyzeHeadless`; cada chamada é estática.

## Quando ativar

Ative esta skill quando o pedido envolver entender código compilado, não fonte:

- "analise este binário / .exe / .dll / .so / .dylib"
- "descompile esta função", "mostre o pseudocódigo", "o que esse endereço faz"
- "xrefs", "quem chama essa função", "onde essa string é usada"
- "liste os procedimentos", "liste as strings", "ache esse padrão de bytes"
- crackme/CTF, malware triage, verificar patch, comparar duas builds

Não ative para código-fonte, JavaScript/Python legível, ou perguntas teóricas sobre RE.

## Fluxo

1. **Abrir a sessão** — `rea.binary_session` lista provedores disponíveis e o que o alvo suporta. Se já existir sessão aberta, pule para o passo 3.
2. **Importar o alvo** — `rea.open_binary` com o caminho absoluto. A primeira importação roda a análise do Ghidra e pode levar minutos em binários grandes; os timeouts já estão configurados em 120s por decompilação e 180s de startup.
3. **Orientar-se antes de mergulhar** — `rea.binary_overview` para arquitetura, formato, entrypoints e contagens. Nunca comece descompilando funções aleatórias.
4. **Achar o alvo** — `rea.list_strings` + `rea.search_strings` para pistas de UI/erros/URLs; `rea.list_procedures` + `rea.search_procedures` por nome; `rea.xrefs` para amarrar uma string a quem a referencia.
5. **Ler o código** — `rea.procedure_pseudo_code` para uma função; `rea.batch_decompile` para várias de uma vez (preferível a N chamadas soltas). `rea.procedure_assembly` quando o pseudocódigo esconder detalhes de calling convention ou instrução específica.
6. **Fechar** — `rea.close_binary` ao terminar, para liberar o projeto Ghidra.

## Regras de uso

- **Sempre** caminho absoluto no `open_binary`.
- Prefira `batch_decompile` a várias chamadas de `procedure_pseudo_code` — reduz ida e volta e custo de contexto.
- Cite endereço e nome de função em toda conclusão ("em `0x401a20` (`check_license`) o loop compara...") para o usuário poder conferir.
- Pseudocódigo do Ghidra é **reconstrução aproximada**, não o fonte original. Declare isso quando a conclusão depender de tipagem inferida.
- Payload de decompilação é limitado a 32 MiB; funções gigantes vêm truncadas — nesse caso leia por faixa com `rea.read_bytes` / `read_function_instructions`.

## Limites

- **Somente leitura.** No Windows o REA opera em P0: não renomeia, não comenta, não edita o banco do Ghidra. Não prometa persistir anotações.
- **Somente estático.** Não há execução, debugger ou tracing dinâmico. Para comportamento em runtime, diga o que dá para inferir do código e o que exigiria execução.
- **Requisitos de ambiente:** Ghidra 12.2+ e JDK 25. Se o servidor não responder, verifique `GHIDRA_INSTALL_DIR` e `JAVA_HOME` no `workspace.yaml` antes de tentar workarounds.
