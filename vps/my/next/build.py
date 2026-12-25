"""One self-contained file for the trial link: python3 build.py out.html"""
import base64, pathlib, re, sys
here = pathlib.Path(__file__).parent; read = lambda n: (here / n).read_text('utf-8')
css = re.sub(r'url\((fonts/[^)]+)\)', lambda m: 'url(data:font/woff2;base64,' + base64.b64encode((here / m[1]).read_bytes()).decode() + ')', read('style.css'))
h = read('index.html').replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '</style>')
h = h.replace('<script src="demo.js"></script>\n<script src="staff.js"></script>\n<script src="app.js"></script>', '<script>\n{\n' + read('demo.js') + read('staff.js') + read('app.js') + '}\n</script>')
assert 'src=' not in h and 'href="style' not in h
pathlib.Path(sys.argv[1]).write_text(h, 'utf-8'); print(len(h))
