-- Consultas de acompanhamento do uso da aplicação.

-- Arquivos e espaço ocupado por usuário
SELECT u.email,
       COUNT(d.id)                               AS datasets,
       COALESCE(SUM(d.row_count), 0)             AS total_rows,
       pg_size_pretty(SUM(LENGTH(d.content))::BIGINT) AS storage
FROM users u
LEFT JOIN datasets d ON d.user_id = u.id
GROUP BY u.email
ORDER BY total_rows DESC;

-- Arquivos com pior preenchimento
SELECT name, row_count, (profile ->> 'completeness_pct')::NUMERIC AS completeness_pct
FROM datasets
ORDER BY completeness_pct ASC
LIMIT 10;
