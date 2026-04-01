import random
import string


CHARSET = string.ascii_letters + string.digits  

def mix_char(c: str) -> str:
    if c not in CHARSET:
        c = 'X' 
    idx  = CHARSET.index(c)           
    salt = random.randint(0, 61)      
    mixed = (idx ^ salt + 13) % 62   
    return CHARSET[mixed]

def encrypt_layer(text: str, target_len: int = 7) -> str:
    if not text:
        text = "X"

    result = ''.join(mix_char(c) for c in text)

    # Pad if shorter than target
    while len(result) < target_len:
        result += mix_char(result[-1])

    return result[:target_len]

def double_encrypt(text: str) -> str:
    layer1      = encrypt_layer(text, 7)            
    layer2      = encrypt_layer(layer1, 7)          
    random_char = random.choice(CHARSET)            

    return layer1 + layer2 + random_char

if __name__ == "__main__":
    print("=" * 55)
    print("String Encrypt")
    print("=" * 55)

    text = input("\nEnter any string to encrypt (default: 'tracker'): ").strip()
    if not text:
        text = "tracker"

    encrypted = double_encrypt(text)
    layer1     = encrypted[:7]
    layer2     = encrypted[7:14]
    rand_char  = encrypted[14]

    print(f"\nOriginal   : {text}")
    print(f"Encrypted  : {encrypted}  ({len(encrypted)} chars)")