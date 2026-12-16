export function capitalizePersonName(value:string){
  return value.trim().normalize().replace(/(^|[^\p{L}\p{M}\p{N}])(\p{L})/gu,
    (_match,boundary:string,letter:string)=>boundary+letter.toUpperCase());
}
