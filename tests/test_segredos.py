"""Verifica que nenhum segredo dos avisos foi parar ao repositório.
Os segredos (chave privada VAPID e AVISOS_SEGREDO) vivem só no Supabase (segredos das Edge Functions e Vault).
Correr: python -I tests/test_segredos.py   (sai com código 1 se alguma regra falhar)"""
import pathlib, re, sys

RAIZ = pathlib.Path(__file__).parent.parent
FORA = {'.git', 'node_modules', '.playwright-mcp', '.superpowers', '.impeccable', '.vscode', '.claude'}
TEXTO = {'.js', '.ts', '.html', '.css', '.sql', '.md', '.json', '.py', '.txt', '.toml', '.yml', '.yaml', '.env'}

def ficheiros():
    for p in RAIZ.rglob('*'):
        if p.is_file() and not (set(p.relative_to(RAIZ).parts) & FORA) and (p.suffix in TEXTO or p.name.startswith('.env')):
            yield p

def main():
    falhas = []
    chave = re.compile(r'[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])')
    for p in ficheiros():
        rel = p.relative_to(RAIZ).as_posix()
        for n, linha in enumerate(p.read_text(encoding='utf-8', errors='replace').splitlines(), 1):
            # algo com ar de chave privada VAPID (43 caracteres base64url) numa linha que fala de "private"/"privada"
            if re.search(r'privat|privad', linha, re.I) and chave.search(linha):
                falhas.append(f'{rel}:{n}: parece uma chave privada VAPID')
    site = [p for p in RAIZ.glob('*') if p.is_file() and p.suffix in {'.js', '.html', '.css'}]
    for p in site:
        t = p.read_text(encoding='utf-8', errors='replace')
        for proibido in ('AVISOS_SEGREDO', 'VAPID_PRIVATE', 'x-avisos-segredo', 'service_role', 'SERVICE_ROLE'):
            if proibido in t:
                falhas.append(f'{p.name}: o site não pode conter {proibido}')
    for p in RAIZ.glob('*.sql'):
        t = p.read_text(encoding='utf-8', errors='replace')
        # o papel service_role pode receber grants; o que nunca pode aparecer é uma chave (JWT eyJ…)
        if re.search(r'eyJ[A-Za-z0-9_-]{10,}\.', t):
            falhas.append(f'{p.name}: SQL do repositório não pode conter chaves (JWT)')
        if re.search(r"vault\.create_secret\(\s*'(?!O-TEU-|https://O-TEU-)", t):
            falhas.append(f'{p.name}: valor de segredo escrito no SQL (usa o marcador O-TEU-SEGREDO)')
    avisos = (RAIZ / 'avisos.sql').read_text(encoding='utf-8')
    if 'O-TEU-ID' not in avisos:
        falhas.append('avisos.sql: falta o marcador O-TEU-ID (o dono troca-o pelo seu id)')
    print('\n'.join(falhas) if falhas else 'segredos OK: nenhuma chave privada nem segredo dos avisos no repositório')
    return 1 if falhas else 0

if __name__ == '__main__':
    sys.exit(main())
