/** A yes/no question. Built in because confirm() is blocked in embedded pages. */
export function ask(question: string, yes: string): Promise<boolean> {
  return new Promise((done) => {
    const d = document.createElement('dialog'), p = document.createElement('p'), row = document.createElement('div');
    d.className = 'ask'; row.className = 'row'; p.textContent = question;
    const button = (text: string, style: string, value: string) => {
      const b = document.createElement('button');
      b.textContent = text; b.className = `btn ${style}`; b.onclick = () => d.close(value);
      row.append(b);
    };
    button('Cancel', 'quiet', ''); button(yes, 'quiet danger', 'yes');
    d.append(p, row); document.body.append(d);
    d.onclose = () => { d.remove(); done(d.returnValue === 'yes'); };
    d.showModal();
  });
}
