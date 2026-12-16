"use client";

/**
 * combobox.jsx
 * Selector con búsqueda (combobox) de uso general.
 * Envuelve los primitivos de Base UI que viven en @/components/ui/combobox.
 *
 * Uso:
 *   <ComboboxBasic
 *     opciones={["Ana Soto", "Pedro Rojas"]}
 *     valor={elegido}                    // controlado (string | null)
 *     onSeleccion={(opcion) => ...}      // llega la opción elegida o null si se limpió
 *     placeholder="Buscar paciente por nombre..."
 *   />
 */

import {
    Combobox,
    ComboboxContent,
    ComboboxEmpty,
    ComboboxInput,
    ComboboxItem,
    ComboboxList,
} from "@/components/ui/combobox"

export function ComboboxBasic({
    opciones = [],
    valor = null,
    onSeleccion,
    placeholder = "Buscar...",
    textoVacio = "Sin resultados.",
    className = "",
}) {
    return (
        <Combobox
            items={opciones}
            value={valor}
            onValueChange={(elegido) => onSeleccion?.(elegido ?? null)}
        >
            <ComboboxInput
                placeholder={placeholder}
                className={`w-full ${className}`}
                showClear
            />
            <ComboboxContent>
                <ComboboxEmpty>{textoVacio}</ComboboxEmpty>
                <ComboboxList>
                    {(item) => (
                        <ComboboxItem key={item} value={item}>
                            {item}
                        </ComboboxItem>
                    )}
                </ComboboxList>
            </ComboboxContent>
        </Combobox>
    )
}
