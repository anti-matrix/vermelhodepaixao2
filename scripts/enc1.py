import string

CHARSET = string.ascii_letters + string.digits  # 62 chars
N = len(CHARSET)
PUBLIC_KEY_LEN = 100


def _key_salts(key: str) -> list[int]:
    if not key:
        raise ValueError("key must not be empty")
    return [CHARSET.index(c) if c in CHARSET else 0 for c in key]


def encrypt(plaintext: str, key: str) -> str:
    salts = _key_salts(key)
    out = []
    for i, c in enumerate(plaintext):
        if c not in CHARSET:
            out.append(c)
            continue
        idx = CHARSET.index(c)
        salt = salts[i % len(salts)]
        out.append(CHARSET[(idx + salt) % N])
    return ''.join(out)


def decrypt(ciphertext: str, key: str) -> str:
    salts = _key_salts(key)
    out = []
    for i, c in enumerate(ciphertext):
        if c not in CHARSET:
            out.append(c)
            continue
        idx = CHARSET.index(c)
        salt = salts[i % len(salts)]
        out.append(CHARSET[(idx - salt) % N])
    return ''.join(out)


def triple_encrypt(text: str, key: str) -> str:
    result = text
    for _ in range(3):
        result = encrypt(result, key)
    return result


def _fix_length(text: str, target: int = PUBLIC_KEY_LEN) -> str:
    if not text:
        text = "X"
    if len(text) >= target:
        return text[:target]
    result = text
    while len(result) < target:
        result += text
    return result[:target]


def generate_public_key(private_key: str, identifier: str) -> str:
    plaintext = private_key + identifier
    cipher = triple_encrypt(plaintext, private_key)
    return _fix_length(cipher)


if __name__ == "__main__":
    key = input("Key: ").strip()
    if not key:
        key = "vdpx"

    text = input("Text to encrypt (default: 'vdpx'): ").strip()
    if not text:
        text = "vdpx"

    cipher = encrypt(text, key)
    plain = decrypt(cipher, key)

    print("=" * 55)
    print(f"Key        : {key}")
    print(f"Plaintext  : {text}")
    print(f"Ciphertext : {cipher}")
    print(f"Decrypted  : {plain}")
    print("=" * 55)
    assert plain == text, "round-trip check failed"
    print("Round-trip OK")

    identifier = input("Identifier for public key (default: 'default'): ").strip()
    if not identifier:
        identifier = "default"

    pub = generate_public_key(key, identifier)
    print(f"Public key ({len(pub)} chars): {pub}")
