export const props = [
    { name: 'Cachorro', file: 'ShibaInu', aliases: ['cachorro','cao','cachorrinho','dog','shiba inu'] },
    { name: 'Raposa', file: 'Fox', aliases: ['raposa','fox'] },
    { name: 'Cavalo', file: 'Horse', aliases: ['cavalo','horse'] }
];
export function catalogProp(name) {
    const query = String(name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
    return props.find(item => item.aliases.includes(query));
}
